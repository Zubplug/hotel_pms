'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';

type QueueEvent = {
  id: string;
  source: 'POS' | 'FRONT_DESK';
  status: string;
  error: string;
  notice: string;
  type: string;
  aggregate: string;
  attempts: number;
  createdAt: string | null;
};

type RawEvent = Record<string, unknown>;

const value = (event: RawEvent, ...keys: string[]): unknown => keys.map(key => event[key]).find(item => item !== undefined && item !== null && item !== '');

const normalizeEvent = (event: RawEvent, source: QueueEvent['source']): QueueEvent => {
  const status = String(value(event, 'status', 'Status') || 'UNKNOWN').toUpperCase();
  const rawError = String(value(event, 'lastError', 'LastError', 'errorMessage', 'ErrorMessage') || '');
  const isCreditTransferNoOp = status === 'SYNCED' && rawError.toUpperCase().startsWith('GUEST_CREDIT_TRANSFER_IGNORED:');
  return {
  id: String(value(event, 'id', 'Id', 'operationId', 'OperationId') || 'unknown'),
  source,
  status,
  error: isCreditTransferNoOp ? '' : rawError,
  notice: isCreditTransferNoOp ? rawError.replace(/^GUEST_CREDIT_TRANSFER_IGNORED:\s*/i, 'Cloud reconciliation: ') : '',
  type: String(value(event, 'eventType', 'EventType', 'operationType', 'OperationType') || 'UNKNOWN').replaceAll('_', ' '),
  aggregate: `${value(event, 'aggregateType', 'AggregateType', 'entityType', 'EntityType') || 'EVENT'}: ${value(event, 'aggregateId', 'AggregateId', 'entityId', 'EntityId') || 'unknown'}`,
  attempts: Number(value(event, 'attemptCount', 'AttemptCount') || 0),
  createdAt: value(event, 'createdAt', 'CreatedAt', 'occurredAt', 'OccurredAt') ? String(value(event, 'createdAt', 'CreatedAt', 'occurredAt', 'OccurredAt')) : null,
  };
};

export function SyncCenterPanel({
  onClose,
  allowPosStaff = false,
  theme = 'light',
}: {
  onClose?: () => void;
  allowPosStaff?: boolean;
  theme?: 'light' | 'spa';
}) {
  const { data: session } = useLodgeCoreSession();
  const { provider, isOnline } = useLodgeCoreProvider();
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'CONFLICT' | 'DEAD_LETTER' | 'SYNCED'>('ALL');
  const isSpaTheme = theme === 'spa';
  const role = (session?.user as unknown as { role?: string } | undefined)?.role;
  const normalizedRole = String(role || '').toUpperCase();
  const isAuthorized = allowPosStaff || [
    'ADMIN',
    'SUPER_ADMIN',
    'OWNER',
    'DIRECTOR',
    'HOTEL_MANAGER',
    'MANAGER',
    'SYSTEM_ADMIN',
    'RECEPTIONIST',
    'FRONT_DESK',
    'FRONT_DESK_MANAGER',
    'CASHIER',
    'POS_CASHIER',
    'GENERAL_CASHIER',
    'WAITER',
    'POS',
    'POS_OPERATOR',
    'SPA_RECEPTIONIST',
    'SPA_CASHIER',
    'SPA_MANAGER',
  ].includes(normalizedRole);

  const { data, refetch } = useQuery({
    queryKey: ['desktop', 'sync-queues'],
    queryFn: async () => {
      const [frontDesk, pos, health] = await Promise.all([
        provider.system?.getOutboxEvents?.() || { success: false, data: [] },
        provider.system?.getSyncEvents?.() || { success: false, data: [] },
        provider.system?.getSyncHealth?.() || { success: false, data: null },
      ]);
      return {
        frontDesk: (Array.isArray(frontDesk?.data) ? frontDesk.data as RawEvent[] : []).map(event => normalizeEvent(event, 'FRONT_DESK')),
        pos: (Array.isArray(pos?.data) ? pos.data as RawEvent[] : []).map(event => normalizeEvent(event, 'POS')),
        health: health?.data || null,
      };
    },
    refetchInterval: 5000,
    enabled: isAuthorized,
  });

  const events = useMemo(() => [...(data?.frontDesk || []), ...(data?.pos || [])].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()), [data]);
  const pending = events.filter(event => ['PENDING', 'PROCESSING', 'FAILED'].includes(event.status));
  const conflicts = events.filter(event => event.status === 'CONFLICT');
  const deadLetters = events.filter(event => ['DEAD_LETTER', 'RETRY_EXHAUSTED'].includes(event.status));
  const synced = events.filter(event => event.status === 'SYNCED');

  const forceSync = async () => {
    setBusy(true);
    try {
      await provider.system?.forceSync?.();
      await new Promise(resolve => setTimeout(resolve, 1500));
      const result = await refetch();
      const failed = [...(result.data?.frontDesk || []), ...(result.data?.pos || [])].filter((event: QueueEvent) => ['FAILED', 'DEAD_LETTER', 'RETRY_EXHAUSTED'].includes(event.status));
      if (failed.length) toast.error(`Sync failed: ${failed[0].error || 'See event details below.'}`, { duration: 10000 });
      else toast.success('Sync completed successfully');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Sync request failed');
    } finally {
      setBusy(false);
    }
  };

  const retryDeadLetters = async () => {
    setBusy(true);
    try {
      const result = await provider.system?.retryDeadLetters?.();
      await provider.system?.forceSync?.();
      await new Promise(resolve => setTimeout(resolve, 1500));
      await refetch();
      toast.success(`${result?.data?.requeuedCount || 0} dead-letter event(s) queued for retry`);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not retry dead-letter events');
    } finally {
      setBusy(false);
    }
  };

  if (session && !isAuthorized) {
    return (
      <div className={isSpaTheme ? 'mx-auto max-w-xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-8 text-center text-sm font-medium text-rose-200' : 'p-8 text-center text-red-600'}>
        You do not have permission to view sync operations.
      </div>
    );
  }

  const filteredEvents = events.filter((event) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'PENDING') return ['PENDING', 'PROCESSING', 'FAILED'].includes(event.status);
    if (statusFilter === 'CONFLICT') return event.status === 'CONFLICT';
    if (statusFilter === 'DEAD_LETTER') return ['DEAD_LETTER', 'RETRY_EXHAUSTED'].includes(event.status);
    return event.status === 'SYNCED';
  });

  if (isSpaTheme) {
    const filterTabs: Array<{ id: typeof statusFilter; label: string; count: number; tone: string }> = [
      { id: 'ALL', label: 'All Events', count: events.length, tone: 'text-white' },
      { id: 'PENDING', label: 'Pending / Failed', count: pending.length, tone: 'text-amber-300' },
      { id: 'CONFLICT', label: 'Conflicts', count: conflicts.length, tone: 'text-orange-300' },
      { id: 'DEAD_LETTER', label: 'Dead Letters', count: deadLetters.length, tone: 'text-rose-300' },
      { id: 'SYNCED', label: 'Synced', count: synced.length, tone: 'text-emerald-300' },
    ];

    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden pb-10 text-slate-100">
        {/* Header */}
        <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#0b1523] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
              )}
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                Offline-First Queue
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Spa Sync Center
            </h1>
            <p className="text-xs text-slate-400 sm:text-sm">
              Monitor local Spa, POS, and Front Desk uploads, inspect sync errors, and retry failed events.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={retryDeadLetters}
              disabled={busy || !deadLetters.length}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry Dead Letters ({deadLetters.length})
            </button>
            <button
              type="button"
              onClick={forceSync}
              disabled={busy || !isOnline}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-4 text-xs font-bold text-[#041410] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'Syncing…' : isOnline ? 'Sync Now' : 'Offline'}
            </button>
          </div>
        </div>

        {/* Engine Health Strip */}
        {data?.health && (
          <div className="rounded-2xl border border-white/[0.08] bg-[#0b1523] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-200">
                <span
                  className={`h-2 w-2 rounded-full ${
                    data.health.network === 'ONLINE'
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                      : 'bg-amber-400'
                  }`}
                />
                Engine:{' '}
                <span className={data.health.network === 'ONLINE' ? 'text-emerald-300' : 'text-amber-300'}>
                  {data.health.network || 'UNKNOWN'}
                </span>
              </span>
              <span className="text-slate-400">
                Last attempt:{' '}
                <strong className="text-slate-200">
                  {data.health.lastPushAttemptAt
                    ? new Date(data.health.lastPushAttemptAt).toLocaleString()
                    : 'Never'}
                </strong>
              </span>
              <span className="text-slate-400">
                Batch: <strong className="tabular-nums text-slate-200">{data.health.lastPushBatchSize ?? 0}</strong>
              </span>
              <span className="text-slate-400">
                HTTP: <strong className="tabular-nums text-slate-200">{data.health.lastPushHttpStatus ?? '—'}</strong>
              </span>
            </div>
            {data.health.lastPushEndpoint && (
              <p className="mt-1.5 truncate font-mono text-[10px] text-slate-500">
                {data.health.lastPushEndpoint}
              </p>
            )}
          </div>
        )}

        {/* KPI / Filter Cards */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {filterTabs.map((t) => {
            const active = statusFilter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusFilter(t.id)}
                className={`rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? 'border-[#d4a853]/55 bg-[#121f31] ring-1 ring-[#d4a853]/25'
                    : 'border-white/[0.07] bg-[#0b1523] hover:border-white/[0.16]'
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {t.label}
                </p>
                <p className={`mt-1 text-2xl font-black tabular-nums ${t.tone}`}>
                  {t.count}
                </p>
              </button>
            );
          })}
        </div>

        {/* Event Queue List */}
        {filteredEvents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0b1523]/70 p-12 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-7 w-7 text-emerald-400" />
            <p className="text-sm font-semibold text-white">
              {events.length === 0 ? 'No local sync events found' : 'No events match this filter'}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Offline checkouts, gift card redemptions, and shift actions appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b1523]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
              <h2 className="text-sm font-bold text-white">
                Local Push Events ({filteredEvents.length})
              </h2>
              <span className="text-[11px] text-slate-400">Auto-refreshes every 5 seconds</span>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {filteredEvents.map((event) => {
                const isSpaEvent = event.aggregate.toUpperCase().startsWith('SPA');
                const badgeLabel = isSpaEvent ? 'SPA' : event.source;
                const badgeClass = isSpaEvent
                  ? 'border-[#d894a3]/35 bg-[#d894a3]/15 text-[#f4c6d0]'
                  : event.source === 'POS'
                    ? 'border-indigo-400/35 bg-indigo-500/15 text-indigo-200'
                    : 'border-sky-400/35 bg-sky-500/15 text-sky-200';
                const statusClass =
                  event.status === 'SYNCED'
                    ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-300'
                    : event.status === 'CONFLICT'
                      ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                      : event.status === 'FAILED' || deadLetters.some((item) => item.id === event.id)
                        ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                        : 'border-sky-400/30 bg-sky-500/12 text-sky-200';

                return (
                  <div
                    key={`${event.source}-${event.id}`}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-start sm:px-5"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeClass}`}>
                          {badgeLabel}
                        </span>
                        <span className="text-xs font-bold text-white sm:text-sm">{event.type}</span>
                        <span className="truncate font-mono text-[11px] text-slate-400">
                          {event.aggregate}
                        </span>
                      </div>
                      <p className="truncate font-mono text-[10px] text-slate-500">ID: {event.id}</p>
                      {event.notice && (
                        <p className="break-words rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                          {event.notice}
                        </p>
                      )}
                      {event.error && (
                        <p className="break-words rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                          {event.error}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusClass}`}>
                        {event.status === 'SYNCED' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : event.status === 'CONFLICT' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : event.status === 'FAILED' || deadLetters.some((item) => item.id === event.id) ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {event.status}
                      </span>
                      <div className="text-[11px] text-slate-400 sm:text-right">
                        <span>Attempts: <strong className="tabular-nums text-slate-200">{event.attempts}</strong></span>
                        {event.createdAt && (
                          <span className="ml-2 sm:ml-0 sm:block text-[10px] text-slate-500">
                            {new Date(event.createdAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 md:p-8 pb-24">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div>
            {onClose && <Button variant="outline" onClick={onClose} className="rounded-full mb-5"><ArrowLeft className="mr-2 h-4 w-4" />Back</Button>}
            <h1 className="text-3xl font-extrabold text-slate-900">Sync & Push Queue</h1>
            <p className="text-slate-500 mt-1">Monitor POS and Front Desk uploads, errors, and retries.</p>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={retryDeadLetters} disabled={busy || !deadLetters.length}><RotateCcw className="mr-2 h-4 w-4" />Retry Dead Letters</Button>
            <Button onClick={forceSync} disabled={busy || !isOnline}><RefreshCw className={busy ? 'mr-2 h-4 w-4 animate-spin' : 'mr-2 h-4 w-4'} />Sync Now</Button>
          </div>
        </div>

        {data?.health && <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm shadow-sm"><div className="flex flex-wrap items-center gap-x-6 gap-y-2"><span className="font-bold text-slate-800">Push engine: <span className={data.health.network === 'ONLINE' ? 'text-emerald-600' : 'text-amber-600'}>{data.health.network || 'UNKNOWN'}</span></span><span className="text-slate-500">Last attempt: <strong className="text-slate-700">{data.health.lastPushAttemptAt ? new Date(data.health.lastPushAttemptAt).toLocaleString() : 'Never'}</strong></span><span className="text-slate-500">Batch: <strong className="text-slate-700">{data.health.lastPushBatchSize ?? 0}</strong></span><span className="text-slate-500">HTTP: <strong className="text-slate-700">{data.health.lastPushHttpStatus ?? '—'}</strong></span></div>{data.health.lastPushEndpoint && <p className="mt-2 truncate font-mono text-xs text-slate-400">{data.health.lastPushEndpoint}</p>}</div>}

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">{[
          ['Pending', pending.length, 'text-amber-600'], ['Conflicts', conflicts.length, 'text-red-600'], ['Dead Letters', deadLetters.length, 'text-rose-700'], ['Synced', synced.length, 'text-emerald-600'], ['Total', events.length, 'text-slate-900'],
        ].map(([label, count, color]) => <div key={String(label)} className="bg-white rounded-2xl border border-slate-200 p-4"><p className="text-xs font-bold uppercase text-slate-400">{label}</p><p className={`text-2xl font-black ${color}`}>{count}</p></div>)}</div>

        {events.length === 0 ? <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center text-slate-500"><CheckCircle2 className="mx-auto mb-3 text-emerald-500" /><p>No local sync events found.</p></div> : <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden"><div className="p-5 border-b border-slate-200 flex items-center justify-between"><h2 className="font-bold text-slate-900">All Local Push Events</h2><span className="text-xs text-slate-500">Auto-refreshes every 5 seconds</span></div><div className="divide-y divide-slate-100">{events.map(event => <div key={`${event.source}-${event.id}`} className="p-5 flex flex-col md:flex-row md:items-center gap-4 justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2 mb-1"><span className={`text-xs font-black px-2 py-1 rounded-full ${event.source === 'POS' ? 'bg-indigo-100 text-indigo-700' : 'bg-blue-100 text-blue-700'}`}>{event.source}</span><span className="font-bold text-slate-800">{event.type}</span><span className="text-xs text-slate-500">{event.aggregate}</span></div><p className="text-xs font-mono text-slate-400 truncate">ID: {event.id}</p>{event.notice && <p className="mt-2 text-sm font-medium text-sky-700 bg-sky-50 rounded-lg px-3 py-2 break-words">{event.notice}</p>}{event.error && <p className="mt-2 text-sm font-medium text-red-700 bg-red-50 rounded-lg px-3 py-2 break-words">{event.error}</p>}</div><div className="flex items-center gap-4 md:justify-end shrink-0"><div className="text-right text-xs text-slate-500"><p className="font-bold">{event.status}</p><p>Attempts: {event.attempts}</p>{event.createdAt && <p>{new Date(event.createdAt).toLocaleString()}</p>}</div>{event.status === 'SYNCED' ? <CheckCircle2 className="text-emerald-500" /> : event.status === 'CONFLICT' ? <AlertTriangle className="text-red-500" /> : event.status === 'FAILED' || deadLetters.some(item => item.id === event.id) ? <XCircle className="text-rose-500" /> : <Clock className="text-amber-500" />}</div></div>)}</div></div>}
      </div>
    </div>
  );
}
