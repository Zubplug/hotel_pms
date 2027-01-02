'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useSpaShellRoutes } from '@/lib/spa/useSpaShellRoutes';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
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
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  spaInputClass,
  spaSecondaryBtnClass,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaConfirmModal } from '@/components/spa/admin/SpaConfirmModal';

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
  preferredSpecialistId?: string | null;
  preferredSpecialistName: string | null;
  preferredDate: string | null;
  timeWindowLabel: string | null;
  description: string;
  staffNote: string | null;
  suggestedServiceId?: string | null;
  suggestedServiceName?: string | null;
  quotedPrice?: number;
  quotedDurationMinutes?: number | null;
  currency?: string;
  appointmentId?: string | null;
};

type TabKey = 'live' | 'upcoming' | 'requests' | 'completed' | 'closed';

const STATUS_BADGE: Record<string, string> = {
  SCHEDULED: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  WAITING: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  ACTIVE: 'bg-teal-500/20 text-teal-200 border-teal-400/40',
  ENDED: 'bg-white/[0.06] text-slate-300 border-white/[0.12]',
  NO_SHOW: 'bg-[#d894a3]/15 text-[#f0c0ca] border-[#d894a3]/30',
  CANCELLED: 'bg-white/[0.04] text-slate-400 border-white/[0.08]',
  OPEN: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  IN_PROGRESS: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
  RESOLVED: 'bg-teal-500/20 text-teal-200 border-teal-400/40',
  CLOSED: 'bg-white/[0.04] text-slate-400 border-white/[0.08]',
};

function ChannelIcon({ channel, className = 'h-3.5 w-3.5' }: { channel: string; className?: string }) {
  if (channel === 'VIDEO') return <Video className={className} />;
  if (channel === 'VOICE') return <PhoneCall className={className} />;
  return <MessageSquare className={className} />;
}

export default function SpaConsultationsPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { isAdminShell, calendarHref, consultationsHref } = useSpaShellRoutes();
  const [tab, setTab] = useState<TabKey>('live');
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [pendingNoShowRoom, setPendingNoShowRoom] = useState<RoomRow | null>(null);
  const [pendingJob, setPendingJob] = useState<'no-show' | 'purge' | null>(null);
  const [isStaffManager, setIsStaffManager] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'CHAT' | 'VOICE' | 'VIDEO'>('ALL');
  const [runningJob, setRunningJob] = useState<'no-show' | 'purge' | null>(null);
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [markingNoShowId, setMarkingNoShowId] = useState<string | null>(null);

  const loadAll = useCallback(
    async (silent = false) => {
      const cacheKey = `spa_consultations:${channelFilter}`;
      const cached = getSpaViewCache<{ rooms: RoomRow[]; requests: RequestRow[]; isStaffManager: boolean }>(cacheKey);
      if (cached && !silent) {
        setRooms(cached.rooms);
        setRequests(cached.requests);
        setIsStaffManager(cached.isStaffManager);
        setLoading(false);
        setRefreshing(true);
      } else if (!silent) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      try {
        if (isDesktopMode) {
          const snapRes = await provider.spa.getSnapshot({});
          const snap = (snapRes?.data ?? {}) as {
            appointments?: any[];
            therapists?: any[];
            services?: any[];
            consultationRequests?: RequestRow[];
          };
          const serviceMap = new Map<string, any>();
          for (const s of snap.services ?? []) {
            if (s?.id) serviceMap.set(String(s.id), s);
          }
          const therapistMap = new Map<string, any>();
          for (const t of snap.therapists ?? []) {
            if (t?.id) therapistMap.set(String(t.id), t);
          }

          const mappedRooms: RoomRow[] = [];
          for (const appt of snap.appointments ?? []) {
            const items = Array.isArray(appt.items) ? appt.items : [];
            const hasConsultService = items.some((it: any) => {
              const svc = serviceMap.get(String(it.spaServiceId || it.service?.id || ''));
              return Boolean(it.service?.isConsultation || svc?.isConsultation);
            });
            const channel = String(appt.consultationChannel || '').toUpperCase();
            if (!channel && !hasConsultService) continue;
            const resolvedChannel = channel || 'CHAT';
            if (channelFilter !== 'ALL' && resolvedChannel !== channelFilter) continue;

            const primaryItem = items[0] ?? {};
            const therapistId = primaryItem.therapistId || primaryItem.therapist?.id || '';
            const therapist = primaryItem.therapist || therapistMap.get(String(therapistId)) || null;
            const apptStatus = String(appt.status || 'SCHEDULED').toUpperCase();
            const roomStatus =
              apptStatus === 'COMPLETED'
                ? 'ENDED'
                : apptStatus === 'IN_PROGRESS'
                  ? 'LIVE'
                  : apptStatus === 'CANCELLED'
                    ? 'CANCELLED'
                    : apptStatus === 'NO_SHOW'
                      ? 'NO_SHOW'
                      : 'SCHEDULED';

            mappedRooms.push({
              id: String(appt.consultationRoomId || appt.id),
              status: roomStatus,
              channel: resolvedChannel,
              consultationTier: null,
              scheduledStart: String(appt.scheduledStart || new Date().toISOString()),
              scheduledEnd: String(appt.scheduledEnd || appt.scheduledStart || new Date().toISOString()),
              consultant: therapist
                ? {
                    id: String(therapist.id || therapistId),
                    displayName: String(therapist.displayName || therapist.name || 'Specialist'),
                    consultantPhotoUrl: therapist.consultantPhotoUrl ?? null,
                  }
                : null,
              appointment: {
                id: String(appt.id),
                appointmentNumber: String(appt.appointmentNumber || ''),
                customerName: String(appt.customerName || 'Guest'),
                customerPhone: appt.customerPhone ?? null,
                customerEmail: appt.customerEmail ?? null,
                status: apptStatus,
                items: items.map((it: any) => ({
                  id: String(it.id || ''),
                  serviceNameSnapshot: it.serviceNameSnapshot ?? it.service?.name ?? null,
                  service: it.service ? { name: String(it.service.name || '') } : null,
                })),
              },
            });
          }

          const desktopReqs = Array.isArray(snap.consultationRequests) ? snap.consultationRequests : [];
          setRooms(mappedRooms);
          setRequests(desktopReqs);
          setIsStaffManager(true);
          setSpaViewCache(cacheKey, { rooms: mappedRooms, requests: desktopReqs, isStaffManager: true });
          return;
        }

        const qs = new URLSearchParams();
        if (channelFilter !== 'ALL') qs.set('channel', channelFilter);
        const rRes = await provider.spa.mutateSetup(`consultations${qs.toString() ? `?${qs.toString()}` : ''}`, 'GET');
        if (rRes.error) throw new Error(rRes.error);
        const rJson = rRes.data || {};
        const nextRooms = (rJson.rooms || []) as RoomRow[];
        setRooms(nextRooms);
        const manager = Boolean(rJson.isStaffManager);
        setIsStaffManager(manager);

        let nextReqs: RequestRow[] = [];
        if (manager) {
          const reqRes = await provider.spa.mutateSetup('consultations/requests', 'GET');
          if (!reqRes.error && reqRes.data) {
            nextReqs = (reqRes.data.requests || []) as RequestRow[];
          }
        }
        setRequests(nextReqs);
        setSpaViewCache(cacheKey, { rooms: nextRooms, requests: nextReqs, isStaffManager: manager });
      } catch (e: any) {
        if (!silent && !cached) toast.error(e?.message || 'Failed to load consultations');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [provider, isDesktopMode, channelFilter],
  );

  useSpaPageLoading(loading && rooms.length === 0 && requests.length === 0);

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
      return [r.appointment?.customerName, r.appointment?.appointmentNumber, r.consultant?.displayName, svc]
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

  const handleMarkNoShow = (room: RoomRow) => {
    if (isDesktopMode) {
      toast.error('Online connection required to mark a consultation room as No-Show.');
      return;
    }
    setPendingNoShowRoom(room);
  };

  const confirmMarkNoShow = async () => {
    const room = pendingNoShowRoom;
    if (!room) return;
    setMarkingNoShowId(room.id);
    try {
      const res = await provider.spa.mutateSetup(`consultations/${room.id}/no-show`, 'POST');
      if (res.error) throw new Error(res.error);
      toast.success('Consultation marked as No-Show');
      setPendingNoShowRoom(null);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to mark no-show');
    } finally {
      setMarkingNoShowId(null);
    }
  };

  const handleRequestStatus = async (reqRow: RequestRow, status: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') => {
    if (isDesktopMode) {
      toast.error('Online connection required to update data requests.');
      return;
    }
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

  const runJob = (job: 'no-show' | 'purge') => {
    if (isDesktopMode) {
      toast.error('Online connection required to run consultation background jobs.');
      return;
    }
    setPendingJob(job);
  };

  const confirmRunJob = async () => {
    const job = pendingJob;
    if (!job) return;
    const label = job === 'no-show' ? 'no-show sweep' : 'transcript retention purge';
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
      setPendingJob(null);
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
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="LodgeCore Spa · Virtual Desk"
        title="Consultations Console"
        description={
          isStaffManager
            ? 'Monitor live waiting rooms, manage upcoming sessions, review client callback requests, and enforce retention policies.'
            : 'Your assigned virtual consultations, waiting room alerts, and completed session records.'
        }
        actions={
          <>
            {isStaffManager && (
              <>
                <button
                  onClick={() => runJob('no-show')}
                  disabled={runningJob !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {runningJob === 'no-show' ? 'Running…' : 'Run No-Show Check'}
                </button>
                <button
                  onClick={() => runJob('purge')}
                  disabled={runningJob !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/10 px-3 py-2 text-xs font-medium text-[#f0c0ca] transition hover:bg-[#d894a3]/20 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {runningJob === 'purge' ? 'Purging…' : 'Retention Purge'}
                </button>
              </>
            )}
          </>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Clients Waiting"
          value={waitingCount}
          sublabel={waitingCount > 0 ? 'Join room promptly' : 'No waiting clients'}
          icon={Clock}
          tone="amber"
        />
        <SpaKpiCard
          label="Active Right Now"
          value={rooms.filter((r) => r.status === 'ACTIVE').length}
          sublabel="Live sessions"
          icon={Video}
          tone="teal"
        />
        <SpaKpiCard
          label="Upcoming Scheduled"
          value={rooms.filter((r) => r.status === 'SCHEDULED').length}
          sublabel="Confirmed slots"
          icon={Calendar}
          tone="sky"
        />
        <SpaKpiCard
          label={isStaffManager ? 'Open Requests' : 'Completed Sessions'}
          value={isStaffManager ? openRequestsCount : rooms.filter((r) => r.status === 'ENDED').length}
          sublabel={isStaffManager ? 'Callback queue' : 'Ended records'}
          icon={isStaffManager ? Inbox : CheckCircle2}
          tone="rose"
        />
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/[0.07] bg-[#0c1624] p-1">
          {tabs
            .filter((t) => !t.hidden)
            .map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === t.key
                    ? 'bg-[#d894a3]/15 text-[#f0c0ca] ring-1 ring-[#d894a3]/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    t.highlight ? 'bg-amber-400 font-bold text-slate-950' : 'bg-white/[0.08] text-slate-300'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client, ref, specialist…"
              className={`${spaInputClass} pl-9 sm:w-64`}
            />
          </div>
          <SpaSelect
            size="sm"
            value={channelFilter}
            onValueChange={(val) => setChannelFilter(val as any)}
            searchable={false}
            aria-label="Filter consultation format"
            className="w-40"
            options={[
              { value: 'ALL', label: 'All Formats' },
              { value: 'VIDEO', label: 'Video', icon: Video },
              { value: 'VOICE', label: 'Voice', icon: PhoneCall },
              { value: 'CHAT', label: 'Chat', icon: MessageSquare },
            ]}
          />
        </div>
      </div>

      {/* Content */}
      {loading && rooms.length === 0 && requests.length === 0 ? (
        <SpaContentSkeleton variant="cards" rows={4} />
      ) : tab === 'requests' ? (
        buckets.requests.length === 0 ? (
          <SpaEmptyState
            icon={Inbox}
            title="No consultation requests found"
            description="Client callback and custom booking requests (CONS-*) appear here."
          />
        ) : (
          <div className="grid gap-3">
            {buckets.requests.map((q) => {
              const ageMinutes = Math.max(0, Math.round((Date.now() - new Date(q.createdAt).getTime()) / 60000));
              const ageLabel =
                ageMinutes < 60
                  ? `${ageMinutes}m ago`
                  : ageMinutes < 1440
                    ? `${Math.floor(ageMinutes / 60)}h ago`
                    : `${Math.floor(ageMinutes / 1440)}d ago`;
              const isOverdue = q.status === 'OPEN' && ageMinutes >= 120;
              const quoted = Number(q.quotedPrice ?? 0);
              const prefillParams = new URLSearchParams({
                book: '1',
                dept: 'CONSULTATION',
                requestId: q.id,
                requestNumber: q.number,
                customerName: q.customerName || '',
                customerPhone: q.customerPhone || '',
                customerEmail: q.requesterEmail || '',
                ...(q.suggestedServiceId ? { serviceId: q.suggestedServiceId } : {}),
                ...(q.preferredSpecialistId ? { therapistId: q.preferredSpecialistId } : {}),
                ...(q.preferredDate ? { date: q.preferredDate } : {}),
              });
              const scheduleHref = `${calendarHref}${calendarHref.includes('?') ? '&' : '?'}${prefillParams.toString()}`;

              return (
                <div
                  key={q.id}
                  className="flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#e5c177]">{q.number}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE[q.status] || STATUS_BADGE.OPEN}`}>
                        {q.status.replace('_', ' ')}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300">
                        <ChannelIcon channel={q.channel} className="h-3 w-3" />
                        {q.channelLabel || q.channel}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          quoted > 0
                            ? 'border-[#e5c177]/35 bg-[#e5c177]/10 text-[#f3dfb0]'
                            : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                        }`}
                      >
                        {quoted > 0
                          ? `₦${quoted.toLocaleString()}${q.quotedDurationMinutes ? ` · ${q.quotedDurationMinutes}m` : ''}`
                          : 'Complimentary (₦0)'}
                      </span>
                      {q.status === 'OPEN' && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            isOverdue
                              ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                              : 'border-white/[0.08] bg-white/[0.03] text-slate-400'
                          }`}
                        >
                          {isOverdue ? `Waiting ${ageLabel}` : ageLabel}
                        </span>
                      )}
                      {q.appointmentId && (
                        <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                          Linked Appointment
                        </span>
                      )}
                    </div>
                    <div className="text-base font-semibold text-white">
                      {q.customerName || q.requesterEmail}
                      {q.topic ? <span className="font-normal text-slate-400"> · {q.topic}</span> : null}
                    </div>
                    {q.suggestedServiceName && (
                      <div className="text-xs text-[#e5c177]">
                        Option: <span className="font-medium text-white">{q.suggestedServiceName}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                      {q.customerPhone && (
                        <a href={`tel:${q.customerPhone}`} className="text-sky-300 hover:underline">
                          {q.customerPhone}
                        </a>
                      )}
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
                    <p className="mt-2 whitespace-pre-wrap rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs text-slate-300">
                      {q.description}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2 lg:w-48 lg:flex-col">
                    <Link
                      href={scheduleHref}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-400/35 bg-teal-500/15 px-3 py-1.5 text-xs font-semibold text-teal-100 transition hover:bg-teal-500/25"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      Schedule Consultation
                    </Link>
                    {!isDesktopMode && q.status === 'OPEN' && (
                      <button
                        disabled={updatingReqId === q.id}
                        onClick={() => handleRequestStatus(q, 'IN_PROGRESS')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        Mark Contacted
                      </button>
                    )}
                    {!isDesktopMode && (q.status === 'OPEN' || q.status === 'IN_PROGRESS') && (
                      <button
                        disabled={updatingReqId === q.id}
                        onClick={() => handleRequestStatus(q, 'RESOLVED')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-200 transition hover:bg-teal-500/20 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark Scheduled
                      </button>
                    )}
                    {!isDesktopMode && q.status !== 'CLOSED' && (
                      <button
                        disabled={updatingReqId === q.id}
                        onClick={() => handleRequestStatus(q, 'CLOSED')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Close
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeRooms.length === 0 ? (
        <SpaEmptyState
          icon={Clock}
          title="No consultations in this view"
          description="Try switching tabs or adjusting your search filters."
        />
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
                className={`flex flex-col gap-3 rounded-2xl border p-4 transition md:flex-row md:items-center md:justify-between ${
                  r.status === 'WAITING'
                    ? 'border-amber-400/45 bg-amber-500/[0.07]'
                    : r.status === 'ACTIVE'
                      ? 'border-teal-400/35 bg-teal-500/[0.05]'
                      : 'border-white/[0.07] bg-[#0c1624]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE[r.status] || STATUS_BADGE.SCHEDULED}`}>
                      {r.status.replace('_', ' ')}
                    </span>
                    {r.status === 'WAITING' && (
                      <span className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-slate-950">
                        Customer Waiting
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300">
                      <ChannelIcon channel={r.channel} className="h-3 w-3" />
                      {r.channel}
                    </span>
                    {r.appointment?.appointmentNumber && (
                      <span className="font-mono text-[11px] text-slate-400">{r.appointment.appointmentNumber}</span>
                    )}
                    {r.rating && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#e5c177]">
                        <Star className="h-3 w-3 fill-[#e5c177]" /> {r.rating.rating}/5
                      </span>
                    )}
                  </div>
                  <div className="truncate text-base font-semibold text-white">
                    {r.appointment?.customerName || 'Client'}
                    <span className="font-normal text-slate-400"> · {serviceName}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>Specialist: {r.consultant?.displayName || 'Unassigned'}</span>
                    <span>{new Date(r.scheduledStart).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    {r.appointment?.customerPhone && <span>{r.appointment.customerPhone}</span>}
                    {typeof r._count?.messages === 'number' && r._count.messages > 0 && (
                      <span>
                        {r._count.messages} msg{r._count.messages === 1 ? '' : 's'}
                      </span>
                    )}
                    {typeof r._count?.followUps === 'number' && r._count.followUps > 0 && (
                      <span>
                        {r._count.followUps} rec{r._count.followUps === 1 ? '' : 's'}
                      </span>
                    )}
                    {r.durationSeconds ? <span>{Math.max(1, Math.round(r.durationSeconds / 60))} min</span> : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canNoShow && (
                    <button
                      disabled={markingNoShowId === r.id}
                      onClick={() => handleMarkNoShow(r)}
                      className="rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/10 px-3 py-2 text-xs font-medium text-[#f0c0ca] transition hover:bg-[#d894a3]/20 disabled:opacity-50"
                    >
                      {markingNoShowId === r.id ? 'Marking…' : 'Mark No-Show'}
                    </button>
                  )}
                  {isAdminShell ? (
                    <Link
                      href={`/spa/consultations/${r.id}/room`}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                        isJoinable
                          ? r.status === 'WAITING'
                            ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                            : 'bg-teal-400 text-[#041b17] hover:bg-teal-300'
                          : 'border border-white/[0.12] bg-white/[0.05] text-slate-200 hover:bg-white/[0.09]'
                      }`}
                    >
                      <ChannelIcon channel={r.channel} className="h-3.5 w-3.5" />
                      {isJoinable ? 'Join Room' : 'View Record'}
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-[11px] font-medium text-slate-400">
                      <ChannelIcon channel={r.channel} className="h-3.5 w-3.5" />
                      Online Room
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SpaConfirmModal
        open={Boolean(pendingNoShowRoom)}
        onOpenChange={(open) => {
          if (!open) setPendingNoShowRoom(null);
        }}
        tone="warning"
        eyebrow="Consultation Attendance"
        title="Mark consultation as No-Show?"
        description={
          <span>
            This marks{' '}
            <strong className="text-white">
              {pendingNoShowRoom?.appointment?.customerName || 'this customer'}
            </strong>
            &apos;s consultation
            {pendingNoShowRoom?.appointment?.appointmentNumber ? (
              <>
                {' '}
                (<strong className="text-white">{pendingNoShowRoom.appointment.appointmentNumber}</strong>)
              </>
            ) : null}{' '}
            as a No-Show and updates its room status.
          </span>
        }
        confirmLabel="Mark No-Show"
        busy={Boolean(pendingNoShowRoom && markingNoShowId === pendingNoShowRoom.id)}
        onConfirm={confirmMarkNoShow}
      />

      <SpaConfirmModal
        open={Boolean(pendingJob)}
        onOpenChange={(open) => {
          if (!open) setPendingJob(null);
        }}
        tone={pendingJob === 'purge' ? 'danger' : 'warning'}
        eyebrow="Background Maintenance Job"
        title={
          pendingJob === 'purge'
            ? 'Run transcript retention purge?'
            : 'Run consultation no-show check?'
        }
        description={
          pendingJob === 'purge' ? (
            <span>
              This permanently purges expired consultation room transcripts according to your retention policy. This
              action cannot be undone.
            </span>
          ) : (
            <span>
              This scans scheduled consultation rooms past their grace window and automatically marks unattended
              sessions as No-Show.
            </span>
          )
        }
        confirmLabel={pendingJob === 'purge' ? 'Run Purge' : 'Run Check'}
        busy={Boolean(runningJob)}
        onConfirm={confirmRunJob}
      />
    </div>
  );
}