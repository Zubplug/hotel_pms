'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useLodgeCoreProvider as useLodgeCore } from '@/lib/desktop/DataProviderContext';

type SyncHealth = {
  network?: string;
  sync?: string;
  phase?: string | null;
  current?: number;
  total?: number;
  message?: string | null;
  lastError?: string | null;
  lastSyncAt?: string | null;
  pendingOperations?: number;
};

type TerminalMeta = {
  name?: string;
  desktopMode?: string;
  propertyId?: string;
  data?: {
    name?: string;
    desktopMode?: string;
    propertyId?: string;
  };
};

type LocalPropertyItem = {
  id?: string;
};

type StageDef = {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  phases: string[];
};

const HYDRATION_STAGES: StageDef[] = [
  {
    id: 'handshake',
    index: 1,
    title: 'Cloud handshake & queue',
    subtitle: 'Verifying device credential & initial sync plan',
    phases: ['PREP', 'PUSH_FD'],
  },
  {
    id: 'catalog',
    index: 2,
    title: 'Staff & property configuration',
    subtitle: 'Operators, cash accounts, room types & rooms',
    phases: ['CASH_ACCOUNTS', 'STAFF', 'ROOM_TYPES', 'ROOMS'],
  },
  {
    id: 'pricing',
    index: 3,
    title: 'Rates & corporate accounts',
    subtitle: 'Rate plans, daily pricing & corporate profiles',
    phases: ['CORPORATE_ACCOUNTS', 'RATE_PLANS', 'RATES'],
  },
  {
    id: 'guest_data',
    index: 4,
    title: 'Reservations, folios & guests',
    subtitle: 'Active stays, guest ledger & SQLite readiness',
    phases: ['RESERVATIONS', 'FOLIOS', 'GUESTS_PAGED', 'COMPLETE'],
  },
];

const PHASE_LABELS: Record<string, string> = {
  PREP: 'Preparing cloud synchronization…',
  PUSH_FD: 'Checking Front Desk upload queue…',
  CASH_ACCOUNTS: 'Syncing cash & settlement accounts…',
  STAFF: 'Downloading staff profiles & PINs…',
  ROOM_TYPES: 'Syncing room categories…',
  CORPORATE_ACCOUNTS: 'Syncing corporate accounts…',
  RATE_PLANS: 'Syncing rate plans…',
  RATES: 'Downloading nightly rates…',
  ROOMS: 'Hydrating room inventory…',
  RESERVATIONS: 'Downloading reservations…',
  FOLIOS: 'Syncing guest folios & charges…',
  GUESTS_PAGED: 'Syncing guest directory…',
  COMPLETE: 'Local SQLite database hydrated',
  AUTH_ERROR: 'Terminal authorization failed',
};

function stageIndexForPhase(phase?: string | null): number {
  if (!phase) return 0;
  const idx = HYDRATION_STAGES.findIndex((s) => s.phases.includes(phase));
  return idx >= 0 ? idx : 0;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function SetupSyncPage() {
  const router = useRouter();
  const { provider, isDesktopMode } = useLodgeCore();

  const [health, setHealth] = useState<SyncHealth | null>(null);
  const [terminalMeta, setTerminalMeta] = useState<TerminalMeta | null>(null);
  const [propertyVerified, setPropertyVerified] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [phaseLog, setPhaseLog] = useState<Array<{ phase: string; label: string; at: string }>>([]);
  const lastLoggedPhase = useRef<string | null>(null);
  const redirectedRef = useRef(false);

  const syncUpper = (health?.sync || '').toUpperCase();
  const networkUpper = (health?.network || '').toUpperCase();
  const isOffline = networkUpper === 'OFFLINE';
  const isError = syncUpper === 'ERROR' || health?.phase === 'AUTH_ERROR';
  const isUpToDate = syncUpper === 'UP_TO_DATE' || syncUpper === 'UPTODATE';
  const isReadyToLaunch = isUpToDate && propertyVerified;

  // Fetch terminal identity metadata once
  useEffect(() => {
    if (!isDesktopMode) return;
    provider.system
      ?.getTerminalStatus?.()
      .then((res: TerminalMeta | null | undefined) => {
        if (res) {
          setTerminalMeta({
            name: res.name || res.data?.name,
            desktopMode: res.desktopMode || res.data?.desktopMode,
            propertyId: res.propertyId || res.data?.propertyId,
          });
        }
      })
      .catch(() => {});
  }, [isDesktopMode, provider]);

  // Elapsed timer
  useEffect(() => {
    if (!isDesktopMode || isReadyToLaunch || isError || isOffline) return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isDesktopMode, isReadyToLaunch, isError, isOffline]);

  // Poll sync health & verify local SQLite property hydration
  useEffect(() => {
    if (!isDesktopMode) {
      router.push('/desktop');
      return;
    }

    // Provisioning already wakes the native sync engine. This screen is the
    // single first-run gate and waits for the complete initial cycle rather
    // than starting a second overlapping cycle.
    const interval = setInterval(async () => {
      try {
        if (!provider.system?.getSyncHealth) return;
        const res = await provider.system.getSyncHealth();
        if (!res?.success || !res.data) return;

        const nextHealth = res.data as SyncHealth;
        setHealth(nextHealth);

        if (nextHealth.phase && nextHealth.phase !== lastLoggedPhase.current) {
          lastLoggedPhase.current = nextHealth.phase;
          const label =
            nextHealth.message ||
            PHASE_LABELS[nextHealth.phase] ||
            `Syncing ${nextHealth.phase.toLowerCase().replaceAll('_', ' ')}…`;
          const at = new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          setPhaseLog((prev) => [{ phase: nextHealth.phase!, label, at }, ...prev].slice(0, 6));
        }

        if (nextHealth.sync === 'UP_TO_DATE' || nextHealth.sync === 'UpToDate') {
          const terminal = (await provider.system?.getTerminalStatus?.()) as TerminalMeta | null | undefined;
          const properties = (await provider.properties.list()) as
            | { data?: LocalPropertyItem[] }
            | LocalPropertyItem[]
            | null
            | undefined;
          const terminalPropertyId = terminal?.propertyId || terminal?.data?.propertyId;
          const localProperties = Array.isArray(properties) ? properties : properties?.data ?? [];
          const ready = Boolean(
            terminalPropertyId &&
              Array.isArray(localProperties) &&
              localProperties.some((property) => property?.id === terminalPropertyId)
          );

          // Full sync is not sufficient by itself: the exact provisioned
          // property must also be visible in local SQLite before login.
          if (ready) {
            setPropertyVerified(true);
            clearInterval(interval);
            if (!redirectedRef.current) {
              redirectedRef.current = true;
              setTimeout(() => router.push('/desktop'), 1500);
            }
          }
        }
      } catch (e) {
        console.error('Failed to get sync health', e);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [isDesktopMode, provider, router]);

  const handleRetry = () => {
    setRetrying(true);
    if (provider.system?.forceSync) {
      provider.system
        .forceSync()
        .catch(console.error)
        .finally(() => setTimeout(() => setRetrying(false), 600));
    } else {
      setRetrying(false);
    }
  };

  const activeStageIndex = useMemo(() => {
    if (isReadyToLaunch) return HYDRATION_STAGES.length;
    if (isUpToDate && !propertyVerified) return HYDRATION_STAGES.length - 1;
    return stageIndexForPhase(health?.phase);
  }, [health?.phase, isReadyToLaunch, isUpToDate, propertyVerified]);

  const currentPhaseText = useMemo(() => {
    if (isOffline) return 'Waiting for internet connection…';
    if (isError) return health?.lastError || health?.message || 'Synchronization paused due to an error.';
    if (isReadyToLaunch) return 'Property projection verified in local SQLite — launching terminal…';
    if (isUpToDate) return 'Verifying local property snapshot…';
    if (health?.message) return health.message;
    if (health?.phase && PHASE_LABELS[health.phase]) return PHASE_LABELS[health.phase];
    return 'Connecting to LodgeCore Cloud…';
  }, [health, isError, isOffline, isReadyToLaunch, isUpToDate]);

  const progressRatio = useMemo(() => {
    if (isReadyToLaunch) return 100;
    const baseStagePct = Math.round((activeStageIndex / HYDRATION_STAGES.length) * 100);
    if (health?.total && health.total > 0 && typeof health.current === 'number') {
      const withinStage = Math.min(1, Math.max(0, health.current / health.total));
      const stageSlice = 100 / HYDRATION_STAGES.length;
      return Math.min(99, Math.round(baseStagePct + withinStage * stageSlice));
    }
    return Math.min(95, Math.max(8, baseStagePct + 10));
  }, [activeStageIndex, health, isReadyToLaunch]);

  return (
    <main className="relative h-full w-full overflow-y-auto bg-[#070d18] text-slate-100">
      {/* Ambient Background Mesh */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute -right-24 -top-24 h-[520px] w-[520px] rounded-full opacity-20 blur-3xl"
          style={{
            background: isReadyToLaunch
              ? 'radial-gradient(circle, #34d399 0%, transparent 65%)'
              : isError || isOffline
              ? 'radial-gradient(circle, #f43f5e 0%, transparent 65%)'
              : 'radial-gradient(circle, #00d4e8 0%, transparent 65%)',
          }}
        />
        <div
          className="absolute -bottom-32 -left-24 h-[440px] w-[440px] rounded-full opacity-15 blur-3xl"
          style={{ background: 'radial-gradient(circle, #2563eb 0%, transparent 65%)' }}
        />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
      </div>

      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-4xl flex-col justify-center px-4 py-8 sm:px-6">
        {/* Top Status Telemetry Bar */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold tracking-tight text-white">
                Lodge<span className="text-cyan-400">Core</span> Sync Engine
              </div>
              <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-400">
                First-run hydration console
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {terminalMeta?.name && (
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-mono text-slate-200">
                {terminalMeta.name}
                {terminalMeta.desktopMode && (
                  <span className="ml-1.5 text-cyan-300">
                    · {terminalMeta.desktopMode === 'FRONT_DESK'
                      ? 'Front Desk'
                      : terminalMeta.desktopMode === 'POOL_POS'
                        ? 'Pool POS'
                        : terminalMeta.desktopMode === 'SPA_POS'
                          ? 'Spa POS'
                          : terminalMeta.desktopMode === 'SPA_RECEPTION'
                            ? 'Spa Reception'
                            : 'PMS POS'}
                  </span>
                )}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-wider ${
                isOffline
                  ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                  : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
              }`}
            >
              {isOffline ? <WifiOff className="h-3 w-3" /> : <Wifi className="h-3 w-3" />}
              {isOffline ? 'Offline' : 'Cloud online'}
            </span>
          </div>
        </div>

        {/* Main Hydration Console Card */}
        <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#0b1424]/92 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          {/* Hero Banner */}
          <div className="border-b border-white/10 bg-gradient-to-r from-[#0e1b30] via-[#0b1424] to-[#0a1929] p-6 sm:p-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                {/* Status Emblem */}
                <div
                  className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border ${
                    isReadyToLaunch
                      ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-300 shadow-[0_0_30px_rgba(52,211,153,0.22)]'
                      : isOffline
                      ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                      : isError
                      ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                      : 'border-cyan-400/40 bg-cyan-400/15 text-cyan-300 shadow-[0_0_30px_rgba(0,212,232,0.2)]'
                  }`}
                >
                  {isReadyToLaunch ? (
                    <CheckCircle2 className="h-8 w-8" />
                  ) : isOffline ? (
                    <WifiOff className="h-8 w-8" />
                  ) : isError ? (
                    <AlertCircle className="h-8 w-8" />
                  ) : (
                    <Loader2 className="h-8 w-8 animate-spin" />
                  )}
                </div>

                <div>
                  <div className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-cyan-300">
                    {isReadyToLaunch
                      ? 'Hydration complete'
                      : isOffline
                      ? 'Connection paused'
                      : isError
                      ? 'Attention required'
                      : 'Synchronizing local database'}
                  </div>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-[1.85rem]">
                    {isReadyToLaunch
                      ? 'Terminal ready to sign in'
                      : isOffline
                      ? 'Internet connection unavailable'
                      : isError
                      ? 'Initial sync interrupted'
                      : 'Preparing offline workspace'}
                  </h1>
                  <p className="mt-1 text-sm text-slate-300">{currentPhaseText}</p>
                </div>
              </div>

              {/* Progress Counter */}
              <div className="flex shrink-0 items-baseline gap-2 rounded-2xl border border-white/10 bg-[#060c16]/80 px-4 py-3 sm:flex-col sm:items-end sm:gap-0.5">
                <span className="text-2xl font-extrabold font-mono tracking-tight text-white">
                  {progressRatio}%
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  Elapsed {formatDuration(elapsedSec)}
                </span>
              </div>
            </div>

            {/* Overall Progress Bar */}
            <div className="mt-6">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isReadyToLaunch
                      ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
                      : isError
                      ? 'bg-rose-400'
                      : isOffline
                      ? 'bg-amber-400'
                      : 'bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-300'
                  }`}
                  style={{ width: `${progressRatio}%` }}
                />
              </div>

              {health?.sync && (health.sync === 'SYNCING' || health.sync === 'Syncing') && (
                <div className="mt-2 flex items-center justify-between text-xs font-mono text-slate-400">
                  <span>Phase: {health.phase || 'INITIALIZING'}</span>
                  <span>
                    {health.total && health.total > 0
                      ? `${health.current ?? 0} / ${health.total} records`
                      : health.total === -1 && health.current
                      ? `Page ${health.current}`
                      : 'Streaming snapshot…'}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Body: 4-Stage Pipeline + Live Telemetry */}
          <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.25fr_0.75fr]">
            {/* Left: 4-Stage Hydration Pipeline */}
            <div className="space-y-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-400">
                  Hydration pipeline
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  {Math.min(activeStageIndex, HYDRATION_STAGES.length)} / {HYDRATION_STAGES.length} stages
                </span>
              </div>

              {HYDRATION_STAGES.map((stage, idx) => {
                const isDone = isReadyToLaunch || idx < activeStageIndex;
                const isActive = !isReadyToLaunch && !isError && !isOffline && idx === activeStageIndex;
                const isStageErr = (isError || isOffline) && idx === activeStageIndex;

                return (
                  <div
                    key={stage.id}
                    className={`flex items-start gap-3.5 rounded-2xl border p-4 transition ${
                      isDone
                        ? 'border-emerald-400/25 bg-emerald-400/[0.06]'
                        : isStageErr
                        ? 'border-rose-400/30 bg-rose-500/[0.07]'
                        : isActive
                        ? 'border-cyan-400/40 bg-cyan-400/[0.08] shadow-[0_0_24px_rgba(0,212,232,0.08)]'
                        : 'border-white/8 bg-[#060c16]/55 opacity-65'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-mono font-bold ${
                        isDone
                          ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-300'
                          : isStageErr
                          ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                          : isActive
                          ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-300'
                          : 'border-white/10 bg-white/[0.03] text-slate-500'
                      }`}
                    >
                      {isDone ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : isStageErr ? (
                        <AlertCircle className="h-3.5 w-3.5" />
                      ) : isActive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        `0${stage.index}`
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white">{stage.title}</span>
                        <span
                          className={`text-[10px] font-mono uppercase tracking-wider ${
                            isDone
                              ? 'text-emerald-300'
                              : isStageErr
                              ? 'text-rose-300'
                              : isActive
                              ? 'text-cyan-300'
                              : 'text-slate-500'
                          }`}
                        >
                          {isDone ? 'Synced' : isStageErr ? 'Paused' : isActive ? 'Running' : 'Queued'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {isActive ? currentPhaseText : stage.subtitle}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Live Sync Feed & Offline Architecture Info */}
            <div className="flex flex-col justify-between gap-4">
              <div className="rounded-2xl border border-white/10 bg-[#060c16]/75 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-400">
                    Sync telemetry log
                  </span>
                  <Cloud className="h-3.5 w-3.5 text-cyan-400" />
                </div>

                {phaseLog.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500">
                    Waiting for first sync telemetry packet…
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {phaseLog.map((entry, idx) => (
                      <li
                        key={`${entry.phase}-${idx}`}
                        className="flex items-start justify-between gap-2 text-xs"
                      >
                        <span
                          className={`truncate ${
                            idx === 0 ? 'font-medium text-cyan-200' : 'text-slate-400'
                          }`}
                        >
                          {entry.label}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-500">
                          {entry.at}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#060c16]/75 p-4 space-y-2.5">
                <div className="text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-slate-400">
                  Local storage guarantees
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>Hardware-bound device credential</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <HardDrive className="h-4 w-4 shrink-0 text-cyan-400" />
                  <span>Offline-first SQLite transaction cache</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <Users className="h-4 w-4 shrink-0 text-indigo-400" />
                  <span>Local operator PIN verification</span>
                </div>
                {typeof health?.pendingOperations === 'number' && health.pendingOperations > 0 && (
                  <div className="flex items-center gap-2.5 text-xs text-amber-300 pt-1 border-t border-white/5">
                    <Layers className="h-4 w-4 shrink-0" />
                    <span>{health.pendingOperations} queued operations pending</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Recovery / Ready Action Footer */}
          {(isError || isOffline || isReadyToLaunch) && (
            <div className="border-t border-white/10 bg-[#08101d] px-6 py-5 sm:px-8">
              {isReadyToLaunch ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm text-emerald-300 font-medium">
                    ✓ All required property data is synced locally. Redirecting to operator sign-in…
                  </div>
                  <button
                    type="button"
                    onClick={() => router.push('/desktop')}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 px-5 text-sm font-bold text-slate-950 transition hover:brightness-105"
                  >
                    Enter workspace
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                    {isOffline
                      ? 'Internet connection unavailable. Restore connectivity and retry to complete initial hydration.'
                      : health?.lastError ||
                        health?.message ||
                        "LodgeCore couldn't complete the initial synchronization."}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleRetry}
                      disabled={retrying}
                      className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-teal-300 px-5 text-sm font-bold text-slate-950 transition hover:brightness-105 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} />
                      {retrying ? 'Retrying sync…' : 'Retry sync'}
                    </button>

                    {health?.lastSyncAt && (
                      <button
                        type="button"
                        onClick={() => router.push('/desktop')}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-5 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.08]"
                      >
                        Continue offline (cached data)
                      </button>
                    )}

                    {health?.phase === 'AUTH_ERROR' && (
                      <button
                        type="button"
                        onClick={() => router.push('/desktop/provision')}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-5 text-sm font-semibold text-amber-200 transition hover:bg-amber-400/20"
                      >
                        <KeyRound className="h-4 w-4" />
                        Re-provision terminal
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
