'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BedDouble,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  Eye,
  Gauge,
  Loader2,
  LockKeyhole,
  Search,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useProperty } from '@/components/PropertyProvider';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CashEmptyState,
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
} from '@/components/cash-management/cash-treasury-ui';
import {
  CASH_DIALOG_CLASS,
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';

type Room = {
  id: string;
  number: string;
  displayName?: string | null;
  status: string;
  housekeepingStatus?: string | null;
  maintenanceStatus?: string | null;
  roomType?: { name?: string | null; code?: string | null } | null;
  building?: { name?: string | null } | null;
  floor?: { name?: string | null; number?: number | null } | null;
  reservationRooms?: Array<{
    status: string;
    roomId?: string | null;
    reservation: {
      id: string;
      status: string;
      primaryGuest?: { firstName?: string | null; lastName?: string | null } | null;
      folios: Array<{ balance: string | number }>;
    };
  }>;
};

type Analytics = {
  generatedAt: string;
  kpis: {
    roomRevenue: number;
    occupancy: number;
    adr: number;
    revpar: number;
    occupiedRooms: number;
    availableRooms: number;
    arrivals: number;
    departures: number;
  };
  trend: Array<{ date: string; revenue: number; occupancyPct: number }>;
};

const money = (value: unknown) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));

const label = (value: string) =>
  value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

const displayRoomNumber = (value: string) => value.split('.').filter(Boolean).pop() || value;

export function RoomAnalysisClient() {
  const { propertyId } = useProperty();
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showRooms, setShowRooms] = useState(false);
  const [roomSearch, setRoomSearch] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState('ALL');

  useEffect(() => {
    if (!propertyId) return;
    let active = true;
    Promise.all([
      fetch(`/api/v1/dashboard/analytics?propertyId=${encodeURIComponent(propertyId)}`, {
        cache: 'no-store',
      }).then(async (response) => {
        const payload = await response.json();
        if (!response.ok || payload?.success === false) {
          throw new Error(payload?.error?.message || 'Unable to load room analytics');
        }
        return payload?.data ?? payload;
      }),
      fetch(
        `/api/v1/rooms?propertyId=${encodeURIComponent(propertyId)}&pageSize=100&sortBy=number&sortOrder=asc`,
        { cache: 'no-store' }
      ).then(async (response) => {
        const payload = await response.json();
        if (!response.ok || payload?.success === false) {
          throw new Error(payload?.error?.message || 'Unable to load room status');
        }
        return payload?.data ?? [];
      }),
    ])
      .then(([summary, roomList]) => {
        if (!active) return;
        setAnalytics(summary as Analytics);
        setRooms(
          (roomList as Room[]).map((room) => ({
            ...room,
            number: displayRoomNumber(room.number),
          }))
        );
        setError(null);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Unable to load room analysis');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [propertyId]);

  const statusGroups = useMemo(() => {
    const groups = new Map<string, number>();
    rooms.forEach((room) => groups.set(room.status, (groups.get(room.status) || 0) + 1));
    return [...groups.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([status, count]) => ({ status, count }));
  }, [rooms]);

  const roomTypeGroups = useMemo(() => {
    const groups = new Map<string, number>();
    rooms.forEach((room) => {
      const type = room.roomType?.name || 'Unassigned';
      groups.set(type, (groups.get(type) || 0) + 1);
    });
    return [...groups.entries()].sort((a, b) => b[1] - a[1]);
  }, [rooms]);

  const outOfOrder = rooms.filter((room) =>
    ['OUT_OF_ORDER', 'OUT_OF_SERVICE', 'MAINTENANCE', 'BLOCKED'].includes(room.status)
  ).length;
  const cleanReady = rooms.filter((room) =>
    ['CLEAN', 'INSPECTED', 'AVAILABLE'].includes(room.status)
  ).length;
  const turnover = rooms.filter((room) => ['DIRTY', 'CLEANING'].includes(room.status)).length;

  const visibleRooms = useMemo(
    () =>
      rooms.filter((room) => {
        const query = roomSearch.trim().toLowerCase();
        const matchesSearch =
          !query ||
          [
            room.number,
            displayRoomNumber(room.number),
            room.displayName || '',
            room.roomType?.name || '',
            room.building?.name || '',
            ...(room.reservationRooms?.flatMap((assignment) => [
              assignment.reservation.primaryGuest?.firstName || '',
              assignment.reservation.primaryGuest?.lastName || '',
            ]) || []),
          ].some((value) => value.toLowerCase().includes(query));
        return matchesSearch && (roomStatusFilter === 'ALL' || room.status === roomStatusFilter);
      }),
    [rooms, roomSearch, roomStatusFilter]
  );

  if (loading) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center bg-[#09090B]">
        <div className="flex items-center gap-3 text-sm font-semibold text-[#E5C17B]">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading room treasury intelligence…
        </div>
      </div>
    );
  }

  if (error || !analytics) {
    return (
      <div className="min-h-[70vh] bg-[#09090B] p-8">
        <div className="mx-auto max-w-2xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-5 text-sm text-rose-200">
          {error || 'Room analysis is unavailable.'}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ml-3 font-bold underline"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const kpis = analytics.kpis;
  const availableRooms = Math.max(0, Number(kpis.availableRooms || 0) - Number(kpis.occupiedRooms || 0));

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      <CashHeroHeader
        eyebrow="Cash Operations · Read Only"
        title="Room Revenue & Occupancy Analysis"
        description="Read-only occupancy, ADR, RevPAR, and room readiness telemetry supporting cash forecasting and reconciliation."
        pulseTone="indigo"
        statusBadge={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5C17B]/30 bg-[#E5C17B]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#F3DDA8]">
            <LockKeyhole className="h-3 w-3" /> Read-Only Ledger
          </span>
        }
        actions={
          <button
            type="button"
            onClick={() => setShowRooms(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E5C17B] bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_10px_24px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8]"
          >
            <Eye className="h-4 w-4" />
            Inspect Room Directory ({rooms.length})
          </button>
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CashMetricTile
            label="Occupancy"
            value={`${Number(kpis.occupancy || 0).toFixed(1)}%`}
            helper={`${kpis.occupiedRooms} of ${kpis.availableRooms} sellable rooms`}
            icon={<Gauge className="h-5 w-5" />}
            tone="indigo"
          />
          <CashMetricTile
            label="Room Revenue"
            value={money(kpis.roomRevenue)}
            helper="Current business-date total"
            icon={<TrendingUp className="h-5 w-5" />}
            tone="emerald"
          />
          <CashMetricTile
            label="ADR"
            value={money(kpis.adr)}
            helper={`RevPAR ${money(kpis.revpar)}`}
            icon={<CalendarCheck className="h-5 w-5" />}
            tone="violet"
          />
          <CashMetricTile
            label="Sellable Availability"
            value={availableRooms}
            helper={`${outOfOrder} room${outOfOrder === 1 ? '' : 's'} out of inventory`}
            icon={<BedDouble className="h-5 w-5" />}
            tone="amber"
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
          <CashPanel
            eyebrow="14-Day Telemetry"
            title="Revenue & Occupancy Trend"
            subtitle="Authoritative business-date room revenue paired with occupancy %. "
            icon={<TrendingUp className="h-4 w-4" />}
            tone="indigo"
            bodyClassName="p-5 sm:p-6"
          >
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={analytics.trend || []}
                  margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="roomRevenueDarkFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) =>
                      new Date(String(value)).toLocaleDateString('en-NG', {
                        month: 'short',
                        day: 'numeric',
                      })
                    }
                  />
                  <YAxis
                    yAxisId="revenue"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) =>
                      Number(value) > 1000 ? `₦${Math.round(Number(value) / 1000)}k` : `₦${value}`
                    }
                  />
                  <YAxis
                    yAxisId="occupancy"
                    orientation="right"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value) => `${value}%`}
                  />
                  <Tooltip
                    formatter={(value, name) =>
                      name === 'Occupancy'
                        ? [`${value ?? 0}%`, String(name ?? '')]
                        : [money(value), 'Room Revenue']
                    }
                    contentStyle={{
                      backgroundColor: '#0D0E12',
                      borderRadius: 12,
                      borderColor: 'rgba(255,255,255,0.12)',
                      color: '#f8fafc',
                    }}
                    labelStyle={{ color: '#94a3b8' }}
                  />
                  <Area
                    yAxisId="revenue"
                    type="monotone"
                    dataKey="revenue"
                    name="Room Revenue"
                    stroke="#818cf8"
                    strokeWidth={2.5}
                    fill="url(#roomRevenueDarkFill)"
                  />
                  <Area
                    yAxisId="occupancy"
                    type="monotone"
                    dataKey="occupancyPct"
                    name="Occupancy"
                    stroke="#34d399"
                    strokeWidth={2.5}
                    fill="none"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CashPanel>

          <CashPanel
            eyebrow="Operational Movement"
            title="Today's Room Flow"
            subtitle="Front-desk volume driving expected cash & settlement workload."
            icon={<BedDouble className="h-4 w-4" />}
            tone="emerald"
            bodyClassName="p-5 sm:p-6 space-y-3"
          >
            <div className="flex items-center justify-between rounded-xl border border-sky-400/20 bg-sky-500/[0.08] p-4">
              <span className="flex items-center gap-2.5 text-xs font-semibold text-sky-200">
                <ArrowDownToLine className="h-4 w-4 text-sky-300" /> Arrivals Expected
              </span>
              <strong className="text-xl font-black text-white tabular-nums">
                {kpis.arrivals}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-violet-400/20 bg-violet-500/[0.08] p-4">
              <span className="flex items-center gap-2.5 text-xs font-semibold text-violet-200">
                <ArrowUpFromLine className="h-4 w-4 text-violet-300" /> Departures Due
              </span>
              <strong className="text-xl font-black text-white tabular-nums">
                {kpis.departures}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] p-4">
              <span className="flex items-center gap-2.5 text-xs font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" /> Clean & Available
              </span>
              <strong className="text-xl font-black text-white tabular-nums">
                {cleanReady}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
              <span className="flex items-center gap-2.5 text-xs font-semibold text-amber-200">
                <Clock3 className="h-4 w-4 text-amber-300" /> Turnover Queue
              </span>
              <strong className="text-xl font-black text-white tabular-nums">{turnover}</strong>
            </div>
          </CashPanel>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <CashPanel
            eyebrow="Inventory State"
            title="Room Status Distribution"
            subtitle="Read-only breakdown across current operational statuses."
            icon={<Gauge className="h-4 w-4" />}
            tone="indigo"
            bodyClassName="p-5 sm:p-6 space-y-4"
          >
            {statusGroups.length ? (
              statusGroups.map(({ status, count }) => {
                const percentage = rooms.length ? Math.round((count / rooms.length) * 100) : 0;
                const danger = [
                  'OUT_OF_ORDER',
                  'OUT_OF_SERVICE',
                  'MAINTENANCE',
                  'BLOCKED',
                ].includes(status);
                return (
                  <div key={status}>
                    <div className="mb-1.5 flex justify-between text-xs">
                      <span className={cn('font-semibold', danger ? 'text-rose-300' : 'text-slate-200')}>
                        {label(status)}
                      </span>
                      <span className="font-semibold text-slate-400 tabular-nums">
                        {count} · {percentage}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          danger
                            ? 'bg-rose-500'
                            : status === 'OCCUPIED'
                            ? 'bg-[#E5C17B]'
                            : 'bg-emerald-500'
                        )}
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="py-8 text-center text-xs text-slate-500">
                No room status data available.
              </p>
            )}
          </CashPanel>

          <CashPanel
            eyebrow="Product Mix"
            title="Room Type Inventory"
            subtitle="Sellable stock composition for revenue context."
            icon={<BedDouble className="h-4 w-4" />}
            tone="violet"
            bodyClassName="p-5 sm:p-6 space-y-2.5"
          >
            {roomTypeGroups.length ? (
              roomTypeGroups.map(([name, count]) => (
                <div
                  key={name}
                  className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="rounded-lg border border-[#E5C17B]/25 bg-[#E5C17B]/12 p-2 text-[#E5C17B]">
                      <BedDouble className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-semibold text-slate-200">{name}</span>
                  </div>
                  <span className="text-xs font-bold text-white tabular-nums">
                    {count} room{count === 1 ? '' : 's'}
                  </span>
                </div>
              ))
            ) : (
              <p className="py-8 text-center text-xs text-slate-500">No room type data available.</p>
            )}
          </CashPanel>
        </div>

        <CashPanel
          eyebrow="Treasury Readout"
          title="Finance & Forecasting Signals"
          subtitle="High-level reconciliation context from property room inventory."
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="emerald"
          bodyClassName="p-5 sm:p-6"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#E5C17B]">
                Occupancy Signal
              </p>
              <p className="mt-1.5 text-sm font-bold text-white">
                {Number(kpis.occupancy || 0) >= 70
                  ? 'Strong room utilization'
                  : 'Capacity remains available'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Pair occupancy with ADR and RevPAR when auditing cash collection forecasts.
              </p>
            </div>
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Revenue Signal
              </p>
              <p className="mt-1.5 text-sm font-bold text-white tabular-nums">
                {money(kpis.roomRevenue)} room revenue
              </p>
              <p className="mt-1 text-xs text-slate-400">
                ADR reflects average occupied-room yield for this active business date.
              </p>
            </div>
            <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Inventory Signal
              </p>
              <p className="mt-1.5 text-sm font-bold text-white">
                {outOfOrder
                  ? `${outOfOrder} room${outOfOrder === 1 ? '' : 's'} unavailable`
                  : 'All rooms sellable'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Inventory constraints are managed through maintenance and rooms teams.
              </p>
            </div>
          </div>
        </CashPanel>

        <p className="text-right text-xs text-slate-500">
          Read-only snapshot generated {new Date(analytics.generatedAt).toLocaleString('en-NG')}
        </p>
      </div>

      {/* Read-only Room Directory Modal */}
      <Dialog open={showRooms} onOpenChange={(open) => !open && setShowRooms(false)}>
        <DialogContent
          showCloseButton={false}
          className={cn(CASH_DIALOG_CLASS, 'flex max-h-[88vh] flex-col sm:max-w-5xl')}
        >
          <CashModalHeader
            icon={<Eye className="h-5 w-5" />}
            eyebrow="Read-Only Room Directory"
            title="Current Property Room Status"
            subtitle={`Showing ${visibleRooms.length} of ${rooms.length} rooms · Ledger debit inspection only`}
            tone="indigo"
            onClose={() => setShowRooms(false)}
          />

          <div className="flex flex-col gap-3 border-b border-white/[0.08] bg-[#0a101d] px-6 py-4 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={roomSearch}
                onChange={(event) => setRoomSearch(event.target.value)}
                placeholder="Search room number, room type, or building…"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#14161D] pl-10 pr-3 text-sm text-[#F8F6F0] placeholder:text-zinc-500 focus:border-[#E5C17B]/55 focus:outline-none"
              />
            </div>
            <div className="sm:w-52">
              <Select
                value={roomStatusFilter}
                onValueChange={(value) => setRoomStatusFilter(value ?? 'ALL')}
              >
                <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                  <SelectItem value="ALL" className="focus:bg-white/[0.08] focus:text-white">
                    All statuses
                  </SelectItem>
                  {statusGroups.map(({ status }) => (
                    <SelectItem
                      key={status}
                      value={status}
                      className="focus:bg-white/[0.08] focus:text-white"
                    >
                      {label(status)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {visibleRooms.length === 0 ? (
              <CashEmptyState
                icon={<BedDouble className="h-6 w-6" />}
                title="No matching rooms"
                description="Try clearing your search or status filter."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleRooms.map((room) => {
                  const unavailable = [
                    'OUT_OF_ORDER',
                    'OUT_OF_SERVICE',
                    'MAINTENANCE',
                    'BLOCKED',
                  ].includes(room.status);
                  const activeAssignment = room.reservationRooms?.find(
                    (assignment) =>
                      assignment.status === 'ACTIVE' &&
                      assignment.roomId === room.id &&
                      assignment.reservation.status === 'CHECKED_IN'
                  );
                  const activeRes = activeAssignment?.reservation;
                  const guestName = activeRes?.primaryGuest
                    ? `${activeRes.primaryGuest.firstName || ''} ${activeRes.primaryGuest.lastName || ''}`.trim()
                    : '';
                  const debitBalance = activeRes
                    ? activeRes.folios?.reduce((acc, folio) => acc + Number(folio.balance || 0), 0) ||
                      0
                    : 0;

                  return (
                    <div
                      key={room.id}
                      className="rounded-xl border border-white/[0.08] bg-[#111216] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-base font-bold text-white">Room {room.number}</p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {room.roomType?.name || 'Unassigned type'}
                            {room.floor?.number !== null && room.floor?.number !== undefined
                              ? ` · Floor ${room.floor.number}`
                              : ''}
                          </p>
                          {activeRes && (
                            <p className="mt-1 text-xs font-semibold text-[#F3DDA8]">
                              Guest: {guestName || 'Guest name unavailable'}
                            </p>
                          )}
                        </div>
                        <CashStatusBadge
                          status={
                            unavailable ? 'EXCEPTION' : room.status === 'OCCUPIED' ? 'OPEN' : 'APPROVED'
                          }
                          label={label(room.status)}
                        />
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.07] pt-3 text-xs">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Housekeeping
                          </p>
                          <p className="mt-0.5 font-medium text-slate-200">
                            {room.housekeepingStatus ? label(room.housekeepingStatus) : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Maintenance
                          </p>
                          <p className="mt-0.5 font-medium text-slate-200">
                            {room.maintenanceStatus ? label(room.maintenanceStatus) : 'Clear'}
                          </p>
                        </div>
                      </div>

                      {activeRes && debitBalance > 0 && (
                        <div className="mt-3 border-t border-white/[0.07] pt-2.5">
                          <span className="inline-flex items-center rounded-full border border-rose-400/25 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200 tabular-nums">
                            Open Folio Debit: {money(debitBalance)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowRooms(false)}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white"
            >
              Close Directory
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
