'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Inbox,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  UserCheck,
  Video,
  XCircle,
} from 'lucide-react';

type RoomRow = {
  id: string;
  status: string;
  channel: string;
  consultationTier?: string | null;
  scheduledStart: string;
  scheduledEnd: string;
  startedAt?: string | null;
  endedAt?: string | null;
  durationSeconds?: number | null;
  customerJoinedAt?: string | null;
  consultantJoinedAt?: string | null;
  consultant: { id: string; displayName: string; consultantPhotoUrl?: string | null } | null;
  appointment: {
    id: string;
    appointmentNumber: string;
    customerName: string;
    customerPhone: string | null;
    customerEmail?: string | null;
    status: string;
    items?: Array<{ id: string; serviceNameSnapshot?: string | null; service?: { name: string } | null }>;
  } | null;
  rating?: { rating: number; review?: string | null } | null;
  _count?: { messages: number; followUps: number };
};

type RequestRow = {
  id: string;
  number: string;
  status: string;
  requesterEmail: string;
  assignee?: string | null;
  createdAt: string;
  customerName: string | null;
  customerPhone: string | null;
  channel: string;
  channelLabel: string | null;
  topic: string | null;
  preferredSpecialistName: string | null;
  preferredDate: string | null;
  timeWindowLabel: string | null;
  description: string;
  staffNote: string | null;
};

type TabKey = 'live' | 'upcoming' | 'requests' | 'completed' | 'closed';

const STATUS_BADGE: Record<string, string> = {
  SCHEDULED: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  WAITING: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  ACTIVE: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
  ENDED: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  NO_SHOW: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  CANCELLED: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
  OPEN: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  IN_PROGRESS: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
  RESOLVED: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
  CLOSED: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
};

function ChannelIcon({ channel, className = 'h-3.5 w-3.5' }: { channel: string; className?: string }) {
  if (channel === 'VIDEO') return <Video className={className} />;
  if (channel === 'VOICE') return <PhoneCall className={className} />;
  return <MessageSquare className={className} />;
}

export default function SpaConsultationsPage() {
  const { provider } = useLodgeCoreProvider();
  const [tab, setTab] = useState<TabKey>('live');
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [isStaffManager, setIsStaffManager] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'CHAT' | 'VOICE' | 'VIDEO'>('ALL');
  const [runningJob, setRunningJob] = useState<'no-show' | 'purge' | null>(null);
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [markingNoShowId, setMarkingNoShowId] = useState<string | null>(null);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const qs = new URLSearchParams();
      if (channelFilter !== 'ALL') qs.set('channel', channelFilter);
      const rRes = await provider.spa.mutateSetup(`consultations${qs.toString() ? `?${qs.toString()}` : ''}`, 'GET');
      if (rRes.error) throw new Error(rRes.error);
      const rJson = rRes.data || {};
      setRooms(rJson.rooms || []);
      const manager = Boolean(rJson.isStaffManager);
      setIsStaffManager(manager);

      if (manager) {
        const reqRes = await provider.spa.mutateSetup('consultations/requests', 'GET');
        if (!reqRes.error && reqRes.data) {
          setRequests(reqRes.data.requests || []);
        }
      } else {
        setRequests([]);
      }
    } catch (e: any) {
      if (!silent) toast.error(e?.message || 'Failed to load consultations');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [provider, channelFilter]);

  useEffect(() => {
    void loadAll(false);
    const id = setInterval(() => void loadAll(true), 15000);
    return () => clearInterval(id);
  }, [loadAll]);

  const term = search.trim().toLowerCase();

  const buckets = useMemo(() => {
    const matchRoom = (r: RoomRow) => {
      if (!term) return true;
      const svc = r.appointment?.items?.[0]?.serviceNameSnapshot || r.appointment?.items?.[0]?.service?.name || '';
      return [
        r.appointment?.customerName,
        r.appointment?.appointmentNumber,
        r.consultant?.displayName,
        svc,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(term);
    };

    const filtered = rooms.filter(matchRoom);
    return {
      live: filtered.filter((r) => r.status === 'WAITING' || r.status === 'ACTIVE'),
      upcoming: filtered
        .filter((r) => r.status === 'SCHEDULED')
        .sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime()),
      completed: filtered.filter((r) => r.status === 'ENDED'),
      closed: filtered.filter((r) => r.status === 'NO_SHOW' || r.status === 'CANCELLED'),
      requests: requests.filter((q) => {
        if (channelFilter !== 'ALL' && q.channel !== channelFilter) return false;
        if (!term) return true;
        return [q.number, q.customerName, q.requesterEmail, q.topic, q.preferredSpecialistName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(term);
      }),
    };
  }, [rooms, requests, term, channelFilter]);

  const waitingCount = useMemo(() => rooms.filter((r) => r.status === 'WAITING').length, [rooms]);
  const openRequestsCount = useMemo(
    () => requests.filter((q) => q.status === 'OPEN' || q.status === 'IN_PROGRESS').length,
    [requests],
  );

  const handleMarkNoShow = async (room: RoomRow) => {
    const name = room.appointment?.customerName || 'this client';
    if (!window.confirm(`Mark ${name}'s consultation as No-Show? This will also update the appointment.`)) return;
    setMarkingNoShowId(room.id);
    try {
      const res = await provider.spa.mutateSetup(`consultations/${room.id}/no-show`, 'POST');
      if (res.error) throw new Error(res.error);
      toast.success('Consultation marked as No-Show');
      await loadAll(true);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to mark no-show');
    } finally {
      setMarkingNoShowId(null);
    }
  };

  const handleRequestStatus = async (reqRow: RequestRow, status: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') => {
    setUpdatingReqId(reqRow.id);
    try {
      const res = await provider.spa.mutateSetup('consultations/requests', 'PATCH', { id: reqRow.id, status });
      if (res.error) throw new Error(res.error);
      toast.success(`Request ${reqRow.number} marked ${status.replace('_', ' ')}`);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to update request');
    } finally {
      setUpdatingReqId(null);
    }
  };

  const runJob = async (job: 'no-show' | 'purge') => {
    const label = job === 'no-show' ? 'no-show sweep' : 'transcript retention purge';
    if (!window.confirm(`Run the ${label} for your property now?`)) return;
    setRunningJob(job);
    try {
      const endpoint = job === 'no-show' ? 'consultations/no-show-job' : 'consultations/purge-job';
      const res = await provider.spa.mutateSetup(endpoint, 'POST');
      if (res.error) throw new Error(res.error);
      const json = res.data || {};
      toast.success(
        job === 'no-show'
          ? `No-show check complete (${json.processed ?? json.updated ?? 0} updated)`
          : `Retention purge complete (${json.purgedCount ?? json.purged ?? 0} rooms purged)`,
      );
      await loadAll(true);
    } catch (e: any) {
      toast.error(e?.message || `Failed to run ${label}`);
    } finally {
      setRunningJob(null);
    }
  };

  const activeRooms =
    tab === 'live'
      ? buckets.live
      : tab === 'upcoming'
        ? buckets.upcoming
        : tab === 'completed'
          ? buckets.completed
          : buckets.closed;

  const tabs: Array<{ key: TabKey; label: string; count: number; highlight?: boolean; hidden?: boolean }> = [
    { key: 'live', label: 'Live & Waiting', count: buckets.live.length, highlight: waitingCount > 0 },
    { key: 'upcoming', label: 'Upcoming', count: buckets.upcoming.length },
    {
      key: 'requests',
      label: 'Requests',
      count: openRequestsCount,
      highlight: openRequestsCount > 0,
      hidden: !isStaffManager,
    },
    { key: 'completed', label: 'Completed', count: buckets.completed.length },
    { key: 'closed', label: 'No-Show / Cancelled', count: buckets.closed.length },
  ];

  return (
    <div className="min-h-screen bg-[#08101c] text-slate-100 p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-white/[0.08] pb-5">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/80 font-semibold">
            LodgeCore Spa · Virtual Desk
          </p>
          <h1 className="mt-1 text-2xl md:text-3xl font-semibold tracking-tight text-white">
            Consultations Console
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {isStaffManager
              ? 'Monitor live waiting rooms, manage upcoming sessions, review client callback requests, and enforce retention policies.'
              : 'Your assigned virtual consultations, waiting room alerts, and completed session records.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isStaffManager && (
            <>
              <button
                onClick={() => runJob('no-show')}
                disabled={runningJob !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 transition"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {runningJob === 'no-show' ? 'Running…' : 'Run No-Show Check'}
              </button>
              <button
                onClick={() => runJob('purge')}
                disabled={runningJob !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {runningJob === 'purge' ? 'Purging…' : 'Run Retention Purge'}
              </button>
            </>
          )}
          <button
            onClick={() => loadAll(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0e192b] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-amber-500/25 bg-[#0e192b] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Clients Waiting</span>
            {waitingCount > 0 && <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />}
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-amber-200">{waitingCount}</div>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-[#0e192b] p-4">
          <div className="text-xs text-slate-400">Active Right Now</div>
          <div className="mt-1.5 text-2xl font-semibold text-emerald-200">
            {rooms.filter((r) => r.status === 'ACTIVE').length}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-4">
          <div className="text-xs text-slate-400">Upcoming Scheduled</div>
          <div className="mt-1.5 text-2xl font-semibold text-sky-200">
            {rooms.filter((r) => r.status === 'SCHEDULED').length}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-4">
          <div className="text-xs text-slate-400">{isStaffManager ? 'Open Requests' : 'Completed Sessions'}</div>
          <div className="mt-1.5 text-2xl font-semibold text-white">
            {isStaffManager ? openRequestsCount : rooms.filter((r) => r.status === 'ENDED').length}
          </div>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/[0.08] bg-[#0e192b] p-1">
          {tabs
            .filter((t) => !t.hidden)
            .map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === t.key
                    ? 'bg-teal-500/20 text-teal-200 border border-teal-400/30'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {t.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                    t.highlight ? 'bg-amber-400 text-slate-950 font-semibold' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client, ref, specialist…"
              className="w-56 md:w-64 rounded-lg border border-white/10 bg-[#0e192b] pl-9 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-teal-400/50 focus:outline-none"
            />
          </div>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value as any)}
            className="rounded-lg border border-white/10 bg-[#0e192b] px-3 py-1.5 text-xs text-slate-200 focus:border-teal-400/50 focus:outline-none"
          >
            <option value="ALL">All Formats</option>
            <option value="VIDEO">Video</option>
            <option value="VOICE">Voice</option>
            <option value="CHAT">Chat</option>
          </select>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid gap-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-white/[0.06] bg-[#0e192b]/70 animate-pulse" />
          ))}
        </div>
      ) : tab === 'requests' ? (
        buckets.requests.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-12 text-center">
            <Inbox className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-3 text-sm font-medium text-slate-300">No consultation requests found</p>
            <p className="mt-1 text-xs text-slate-500">Client callback and custom booking requests (CONS-*) appear here.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {buckets.requests.map((q) => (
              <div
                key={q.id}
                className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-amber-300">{q.number}</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${STATUS_BADGE[q.status] || STATUS_BADGE.OPEN}`}>
                      {q.status.replace('_', ' ')}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
                      <ChannelIcon channel={q.channel} className="h-3 w-3" />
                      {q.channelLabel || q.channel}
                    </span>
                  </div>
                  <div className="text-base font-semibold text-white">
                    {q.customerName || q.requesterEmail}
                    {q.topic ? <span className="font-normal text-slate-400"> · {q.topic}</span> : null}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                    {q.customerPhone && <span>{q.customerPhone}</span>}
                    <span>{q.requesterEmail}</span>
                    {q.preferredSpecialistName && <span>Prefers: {q.preferredSpecialistName}</span>}
                    {q.preferredDate && (
                      <span>
                        Requested: {q.preferredDate}
                        {q.timeWindowLabel ? ` (${q.timeWindowLabel})` : ''}
                      </span>
                    )}
                    <span>Submitted {new Date(q.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-xs text-slate-300/90 whitespace-pre-wrap rounded-lg border border-white/[0.06] bg-[#08101c]/60 p-2.5 mt-2">
                    {q.description}
                  </p>
                </div>

                <div className="flex flex-wrap lg:flex-col gap-2 shrink-0 lg:w-44">
                  <Link
                    href="/spa/calendar"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-500/20 border border-teal-400/30 px-3 py-1.5 text-xs font-medium text-teal-200 hover:bg-teal-500/30 transition"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    Schedule in Calendar
                  </Link>
                  {q.status === 'OPEN' && (
                    <button
                      disabled={updatingReqId === q.id}
                      onClick={() => handleRequestStatus(q, 'IN_PROGRESS')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Mark Contacted
                    </button>
                  )}
                  {(q.status === 'OPEN' || q.status === 'IN_PROGRESS') && (
                    <button
                      disabled={updatingReqId === q.id}
                      onClick={() => handleRequestStatus(q, 'RESOLVED')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Scheduled
                    </button>
                  )}
                  {q.status !== 'CLOSED' && (
                    <button
                      disabled={updatingReqId === q.id}
                      onClick={() => handleRequestStatus(q, 'CLOSED')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Close
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : activeRooms.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#0e192b] p-12 text-center">
          <Clock className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-medium text-slate-300">No consultations in this view</p>
          <p className="mt-1 text-xs text-slate-500">Try switching tabs or adjusting your search filters.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {activeRooms.map((r) => {
            const serviceName =
              r.appointment?.items?.[0]?.serviceNameSnapshot ||
              r.appointment?.items?.[0]?.service?.name ||
              'Virtual Consultation';
            const isJoinable = !['ENDED', 'NO_SHOW', 'CANCELLED'].includes(r.status);
            const canNoShow = ['SCHEDULED', 'WAITING'].includes(r.status);

            return (
              <div
                key={r.id}
                className={`rounded-xl border p-4 transition flex flex-col gap-3 md:flex-row md:items-center md:justify-between ${
                  r.status === 'WAITING'
                    ? 'border-amber-400/50 bg-amber-500/[0.07]'
                    : r.status === 'ACTIVE'
                      ? 'border-emerald-400/40 bg-emerald-500/[0.05]'
                      : 'border-white/[0.08] bg-[#0e192b]'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${STATUS_BADGE[r.status] || STATUS_BADGE.SCHEDULED}`}>
                      {r.status.replace('_', ' ')}
                    </span>
                    {r.status === 'WAITING' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-slate-950 animate-pulse">
                        Customer Waiting
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
                      <ChannelIcon channel={r.channel} className="h-3 w-3" />
                      {r.channel}
                    </span>
                    {r.appointment?.appointmentNumber && (
                      <span className="font-mono text-[11px] text-slate-400">{r.appointment.appointmentNumber}</span>
                    )}
                    {r.rating && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                        <Star className="h-3 w-3 fill-amber-300" /> {r.rating.rating}/5
                      </span>
                    )}
                  </div>
                  <div className="text-base font-semibold text-white truncate">
                    {r.appointment?.customerName || 'Client'}
                    <span className="font-normal text-slate-400"> · {serviceName}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>Specialist: {r.consultant?.displayName || 'Unassigned'}</span>
                    <span>{new Date(r.scheduledStart).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    {r.appointment?.customerPhone && <span>{r.appointment.customerPhone}</span>}
                    {typeof r._count?.messages === 'number' && r._count.messages > 0 && (
                      <span>{r._count.messages} msg{r._count.messages === 1 ? '' : 's'}</span>
                    )}
                    {typeof r._count?.followUps === 'number' && r._count.followUps > 0 && (
                      <span>{r._count.followUps} rec{r._count.followUps === 1 ? '' : 's'}</span>
                    )}
                    {r.durationSeconds ? <span>{Math.max(1, Math.round(r.durationSeconds / 60))} min</span> : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canNoShow && (
                    <button
                      disabled={markingNoShowId === r.id}
                      onClick={() => handleMarkNoShow(r)}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 transition"
                    >
                      {markingNoShowId === r.id ? 'Marking…' : 'Mark No-Show'}
                    </button>
                  )}
                  <Link
                    href={`/spa/consultations/${r.id}/room`}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                      isJoinable
                        ? r.status === 'WAITING'
                          ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                          : 'bg-teal-500 text-slate-950 hover:bg-teal-400'
                        : 'border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <ChannelIcon channel={r.channel} className="h-3.5 w-3.5" />
                    {isJoinable ? 'Join Room' : 'View Record'}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}