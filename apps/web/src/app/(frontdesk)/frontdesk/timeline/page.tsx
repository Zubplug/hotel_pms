'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  addDays,
  differenceInCalendarDays,
  format,
  isSameDay,
  parseISO,
  startOfDay,
} from 'date-fns';
import {
  ArrowLeft,
  Ban,
  BedDouble,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  CalendarClock,
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import { formatRoomNumber } from '@/lib/format-room';
import { parseGuestAlert, PRIORITY_META, type ReservationPriorityTypeValue } from '@/lib/guest-alerts';
import { FrontDeskHeroHeader, FrontDeskMetricTile } from '@/components/frontdesk/frontdesk-ui';
import { FrontDeskRoomBlockDialog } from '@/components/frontdesk/FrontDeskRoomBlockDialog';
import { FrontDeskReassignRoomDialog } from '@/components/frontdesk/FrontDeskReassignRoomDialog';
import { FrontDeskExtendStayDialog } from '@/components/frontdesk/FrontDeskExtendStayDialog';
import { FrontDeskCheckInDialog } from '@/components/frontdesk/FrontDeskCheckInDialog';
import { FrontDeskQuickCheckoutDialog } from '@/components/frontdesk/FrontDeskQuickCheckoutDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { cn } from '@/lib/utils';

type RangeDays = 7 | 14 | 21;

function toDateOnly(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return startOfDay(value);
  const str = String(value);
  const iso = str.length >= 10 ? str.slice(0, 10) : str;
  const parsed = parseISO(iso);
  if (!Number.isNaN(parsed.getTime())) return startOfDay(parsed);
  const fallback = new Date(str);
  return Number.isNaN(fallback.getTime()) ? null : startOfDay(fallback);
}

function getReservationRoomInfo(res: any): { roomId: string | null; roomNumber: string | null } {
  const activeRr =
    res?.reservationRooms?.find((rr: any) => rr?.status === 'ACTIVE') ??
    res?.reservationRooms?.[0];
  const roomId = activeRr?.room?.id || activeRr?.roomId || res?.roomId || null;
  const roomNumber = activeRr?.room?.number || res?.roomNumber || null;
  return { roomId, roomNumber };
}

function getGuestName(res: any): string {
  if (res?.primaryGuest) {
    const full = `${res.primaryGuest.firstName || ''} ${res.primaryGuest.lastName || ''}`.trim();
    if (full) return full;
  }
  if (res?.guest) {
    const full = `${res.guest.firstName || ''} ${res.guest.lastName || ''}`.trim();
    if (full) return full;
  }
  return res?.guestName || 'Guest';
}

function getStatusBarStyle(status: string, isDnr: boolean): string {
  if (isDnr) {
    return 'border-rose-400/70 bg-rose-600/30 text-rose-50 hover:bg-rose-600/45';
  }
  switch (String(status || '').toUpperCase()) {
    case 'CHECKED_IN':
      return 'border-emerald-400/50 bg-emerald-500/25 text-emerald-100 hover:bg-emerald-500/35';
    case 'CONFIRMED':
      return 'border-[#E5C17B]/55 bg-[#E5C17B]/20 text-[#F8E7BE] hover:bg-[#E5C17B]/30';
    case 'CHECKED_OUT':
      return 'border-slate-500/40 bg-slate-600/25 text-slate-300 hover:bg-slate-600/35';
    case 'NO_SHOW':
      return 'border-amber-500/50 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30';
    default:
      return 'border-sky-400/45 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30';
  }
}

function getRoomStatusDot(status: string, housekeepingStatus?: string): string {
  const s = String(status || '').toUpperCase();
  const hk = String(housekeepingStatus || '').toUpperCase();
  if (s === 'OUT_OF_ORDER' || s === 'MAINTENANCE' || s === 'OUT_OF_SERVICE') return 'bg-rose-400';
  if (s === 'OCCUPIED') return 'bg-sky-400';
  if (hk === 'DIRTY') return 'bg-amber-400';
  return 'bg-emerald-400';
}

const COL_WIDTH_PX = 92;
const ROOM_COL_WIDTH_PX = 188;

export default function FrontDeskTimelinePage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const queryClient = useQueryClient();

  const today = useMemo(() => startOfDay(new Date()), []);
  const [rangeStart, setRangeStart] = useState<Date>(() => addDays(startOfDay(new Date()), -1));
  const [rangeDays, setRangeDays] = useState<RangeDays>(14);
  const [search, setSearch] = useState('');
  const [roomTypeFilter, setRoomTypeFilter] = useState('ALL');

  const [selectedReservation, setSelectedReservation] = useState<any | null>(null);
  const [reassignReservation, setReassignReservation] = useState<any | null>(null);
  const [extendReservation, setExtendReservation] = useState<any | null>(null);
  const [checkInReservationId, setCheckInReservationId] = useState<string | null>(null);
  const [checkOutReservation, setCheckOutReservation] = useState<any | null>(null);
  const [blockRoom, setBlockRoom] = useState<{ id: string; number: string } | null>(null);

  const days = useMemo(
    () => Array.from({ length: rangeDays }, (_, i) => addDays(rangeStart, i)),
    [rangeStart, rangeDays],
  );
  const rangeEnd = days[days.length - 1];

  const { data: roomsRaw, isLoading: roomsLoading, isFetching: roomsFetching } = useQuery({
    queryKey: ['frontdesk', 'timeline-rooms', propertyId],
    enabled: !!propertyId,
    queryFn: async () => {
      const first = (await provider.rooms.list(propertyId, { page: '1', pageSize: '100' })) as any;
      const firstList = Array.isArray(first) ? first : first?.data ?? [];
      const totalPages = Number(first?.meta?.totalPages ?? 1);
      if (totalPages <= 1 || Array.isArray(first)) return first;
      const all = [...firstList];
      for (let page = 2; page <= totalPages; page++) {
        const next = (await provider.rooms.list(propertyId, { page: String(page), pageSize: '100' })) as any;
        const nextList = Array.isArray(next) ? next : next?.data ?? [];
        all.push(...nextList);
      }
      return { ...first, data: all };
    },
  });

  const { data: reservationsRaw, isLoading: resLoading, isFetching: resFetching } = useQuery({
    queryKey: ['frontdesk', 'timeline-reservations', propertyId],
    enabled: !!propertyId,
    queryFn: async () => provider.reservations.list(propertyId, { page: '1', pageSize: '250' }),
  });

  const { data: blocksRaw, isLoading: blocksLoading, isFetching: blocksFetching } = useQuery({
    queryKey: ['frontdesk', 'timeline-blocks', propertyId],
    enabled: !!propertyId && !!provider.roomBlocks,
    queryFn: async () => provider.roomBlocks!.list(propertyId),
  });

  const rooms: any[] = useMemo(() => {
    const raw = roomsRaw as any;
    const list = Array.isArray(raw) ? raw : raw?.data ?? [];
    return [...list].sort((a, b) =>
      String(a?.number || '').localeCompare(String(b?.number || ''), undefined, { numeric: true }),
    );
  }, [roomsRaw]);

  const reservations: any[] = useMemo(() => {
    const raw = reservationsRaw as any;
    const list = Array.isArray(raw) ? raw : raw?.data?.items ?? raw?.data ?? raw?.items ?? [];
    return list.filter((r: any) => !['CANCELLED'].includes(String(r?.status || '').toUpperCase()));
  }, [reservationsRaw]);

  const blocks: any[] = useMemo(() => {
    const raw = blocksRaw as any;
    const list = Array.isArray(raw) ? raw : raw?.data ?? [];
    return list.filter((b: any) => String(b?.status || 'ACTIVE').toUpperCase() === 'ACTIVE');
  }, [blocksRaw]);

  const roomTypes = useMemo(() => {
    const names = new Set<string>();
    for (const room of rooms) {
      if (room?.roomType?.name) names.add(room.roomType.name);
    }
    return Array.from(names).sort();
  }, [rooms]);

  const visibleRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((room) => {
      if (roomTypeFilter !== 'ALL' && room?.roomType?.name !== roomTypeFilter) return false;
      if (!q) return true;
      const roomMatch =
        String(room.number || '').toLowerCase().includes(q) ||
        formatRoomNumber(room.number).toLowerCase().includes(q) ||
        String(room?.roomType?.name || '').toLowerCase().includes(q);
      if (roomMatch) return true;
      const hasMatchingGuest = reservations.some((r) => {
        const info = getReservationRoomInfo(r);
        if (info.roomId !== room.id && info.roomNumber !== room.number) return false;
        return (
          getGuestName(r).toLowerCase().includes(q) ||
          String(r.confirmationNumber || '').toLowerCase().includes(q)
        );
      });
      return hasMatchingGuest;
    });
  }, [rooms, roomTypeFilter, search, reservations]);

  const groupedRooms = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const room of visibleRooms) {
      const groupName = room?.roomType?.name || 'Standard Rooms';
      const arr = map.get(groupName) || [];
      arr.push(room);
      map.set(groupName, arr);
    }
    return Array.from(map.entries());
  }, [visibleRooms]);

  const resByRoomId = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const res of reservations) {
      const { roomId } = getReservationRoomInfo(res);
      if (!roomId) continue;
      const checkIn = toDateOnly(res.checkIn || res.checkInDate);
      const checkOut = toDateOnly(res.checkOut || res.checkOutDate);
      if (!checkIn || !checkOut) continue;
      // Overlap check: [checkIn, checkOut) overlaps [rangeStart, rangeEnd + 1)
      if (checkOut <= rangeStart || checkIn > rangeEnd) continue;
      const list = map.get(roomId) || [];
      list.push({ ...res, _checkIn: checkIn, _checkOut: checkOut });
      map.set(roomId, list);
    }
    return map;
  }, [reservations, rangeStart, rangeEnd]);

  const blocksByRoomId = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const block of blocks) {
      if (!block?.roomId) continue;
      const start = toDateOnly(block.startDate);
      const end = toDateOnly(block.endDate);
      if (!start || !end) continue;
      if (end < rangeStart || start > rangeEnd) continue;
      const list = map.get(block.roomId) || [];
      list.push({ ...block, _start: start, _end: end });
      map.set(block.roomId, list);
    }
    return map;
  }, [blocks, rangeStart, rangeEnd]);

  const kpis = useMemo(() => {
    const occupiedToday = reservations.filter((r) => {
      const ci = toDateOnly(r.checkIn || r.checkInDate);
      const co = toDateOnly(r.checkOut || r.checkOutDate);
      return r.status === 'CHECKED_IN' || (ci && co && ci <= today && co > today && r.status === 'CONFIRMED');
    }).length;
    const arrivalsToday = reservations.filter((r) => {
      const ci = toDateOnly(r.checkIn || r.checkInDate);
      return ci && isSameDay(ci, today) && r.status === 'CONFIRMED';
    }).length;
    const blockedToday = new Set(
      blocks
        .filter((b) => {
          const s = toDateOnly(b.startDate);
          const e = toDateOnly(b.endDate);
          return s && e && s <= today && e >= today;
        })
        .map((b) => b.roomId),
    ).size;
    return {
      totalRooms: rooms.length,
      occupiedToday,
      arrivalsToday,
      blockedToday,
    };
  }, [rooms, reservations, blocks, today]);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'timeline-rooms', propertyId] }),
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'timeline-reservations', propertyId] }),
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'timeline-blocks', propertyId] }),
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] }),
    ]);
  };

  const isLoading = roomsLoading || resLoading || blocksLoading;
  const isFetching = roomsFetching || resFetching || blocksFetching;
  const timelineWidth = rangeDays * COL_WIDTH_PX;

  return (
    <div className="min-h-screen bg-[#09090B] text-white px-4 py-6 sm:px-6 lg:px-8 space-y-5">
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => goBack(router, '/frontdesk')}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Desk
          </button>
          <button
            type="button"
            onClick={() => router.push('/frontdesk/rooms')}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition"
          >
            <BedDouble className="h-3.5 w-3.5 text-[#E5C17B]" /> Room Status
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} /> Refresh
          </button>
        </div>
      </div>

      <FrontDeskHeroHeader
        eyebrow="Tape Chart · Offline Ready"
        title="Room-by-Date Timeline"
        description="Visual room occupancy grid across dates. Click any reservation bar to check in, check out, reassign, or extend — click an empty cell to place a room block."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <FrontDeskMetricTile label="Total Rooms" value={String(kpis.totalRooms)} icon={<BedDouble className="h-5 w-5" />} />
        <FrontDeskMetricTile label="Occupied Today" value={String(kpis.occupiedToday)} icon={<KeyRound className="h-5 w-5" />} tone="emerald" />
        <FrontDeskMetricTile label="Arrivals Today" value={String(kpis.arrivalsToday)} icon={<LogIn className="h-5 w-5" />} tone={kpis.arrivalsToday > 0 ? 'amber' : 'gold'} />
        <FrontDeskMetricTile label="Blocked Today" value={String(kpis.blockedToday)} icon={<Ban className="h-5 w-5" />} tone={kpis.blockedToday > 0 ? 'amber' : 'emerald'} />
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111216] p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRangeStart((d) => addDays(d, -7))}
            className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-slate-300 hover:bg-white/[0.08]"
            aria-label="Previous week"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setRangeStart(addDays(today, -1))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5C17B]/40 bg-[#E5C17B]/10 px-3 py-1.5 text-xs font-semibold text-[#F3DDA8] hover:bg-[#E5C17B]/20"
          >
            <CalendarDays className="h-3.5 w-3.5" /> Today
          </button>
          <button
            type="button"
            onClick={() => setRangeStart((d) => addDays(d, 7))}
            className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-slate-300 hover:bg-white/[0.08]"
            aria-label="Next week"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="ml-1 text-xs font-semibold text-slate-300">
            {format(rangeStart, 'd MMM')} — {format(rangeEnd, 'd MMM yyyy')}
          </span>
          <div className="ml-2 flex rounded-lg border border-white/10 bg-[#09090B] p-0.5">
            {([7, 14, 21] as RangeDays[]).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRangeDays(n)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-semibold transition',
                  rangeDays === n ? 'bg-[#E5C17B] text-[#09090B]' : 'text-slate-400 hover:text-white',
                )}
              >
                {n}d
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search room, guest, ref…"
              className="w-48 rounded-lg border border-white/10 bg-[#09090B] pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
          </div>
          <Select value={roomTypeFilter} onValueChange={(v) => setRoomTypeFilter(v ?? 'ALL')}>
            <SelectTrigger className={cn(FRONTDESK_SELECT_TRIGGER_CLASS, 'h-9 w-44 text-xs')}>
              <SelectValue placeholder="All Room Types">
                {roomTypeFilter === 'ALL' ? 'All Room Types' : roomTypeFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
              <SelectItem value="ALL">All Room Types</SelectItem>
              {roomTypes.map((rt) => (
                <SelectItem key={rt} value={rt}>{rt}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400 px-1">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-emerald-400/50 bg-emerald-500/25" /> Checked In</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-[#E5C17B]/55 bg-[#E5C17B]/20" /> Confirmed</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-slate-500/40 bg-slate-600/25" /> Checked Out</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-rose-400/70 bg-rose-600/30" /> Do Not Rent</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-amber-500/50 bg-amber-500/20" /> Room Block (OOO/OOS/Maint)</span>
      </div>

      {/* Tape Chart Grid */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#111216] overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading room timeline…
          </div>
        ) : groupedRooms.length === 0 ? (
          <div className="py-20 text-center text-sm text-slate-400">
            No rooms match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div style={{ minWidth: ROOM_COL_WIDTH_PX + timelineWidth }}>
              {/* Sticky header row */}
              <div className="flex border-b border-white/[0.08] bg-[#15171D]">
                <div
                  className="sticky left-0 z-20 shrink-0 border-r border-white/[0.08] bg-[#15171D] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-400"
                  style={{ width: ROOM_COL_WIDTH_PX }}
                >
                  Room / Type
                </div>
                <div className="flex">
                  {days.map((day) => {
                    const isToday = isSameDay(day, today);
                    const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                    return (
                      <div
                        key={day.toISOString()}
                        style={{ width: COL_WIDTH_PX }}
                        className={cn(
                          'shrink-0 border-r border-white/[0.05] px-1.5 py-2 text-center',
                          isToday
                            ? 'bg-[#E5C17B]/15 border-b-2 border-b-[#E5C17B]'
                            : isWeekend
                              ? 'bg-white/[0.02]'
                              : '',
                        )}
                      >
                        <p className={cn('text-[10px] font-semibold uppercase tracking-wide', isToday ? 'text-[#E5C17B]' : 'text-slate-500')}>
                          {format(day, 'EEE')}
                        </p>
                        <p className={cn('text-xs font-bold mt-0.5', isToday ? 'text-white' : 'text-slate-300')}>
                          {format(day, 'd MMM')}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Grouped Room Rows */}
              {groupedRooms.map(([typeName, groupRooms]) => (
                <div key={typeName}>
                  <div className="flex border-b border-white/[0.06] bg-white/[0.025]">
                    <div
                      className="sticky left-0 z-10 shrink-0 border-r border-white/[0.08] bg-[#14161B] px-4 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[#E5C17B]"
                      style={{ width: ROOM_COL_WIDTH_PX }}
                    >
                      {typeName} ({groupRooms.length})
                    </div>
                    <div className="flex-1" />
                  </div>

                  {groupRooms.map((room) => {
                    const roomReservations = resByRoomId.get(room.id) || [];
                    const roomBlocks = blocksByRoomId.get(room.id) || [];

                    return (
                      <div
                        key={room.id}
                        className="flex border-b border-white/[0.05] hover:bg-white/[0.015] transition-colors"
                      >
                        {/* Sticky Room label */}
                        <div
                          onClick={() => setBlockRoom({ id: room.id, number: room.number })}
                          className="sticky left-0 z-10 shrink-0 cursor-pointer border-r border-white/[0.08] bg-[#111216] px-4 py-3 hover:bg-[#171922] transition"
                          style={{ width: ROOM_COL_WIDTH_PX }}
                          title="Click to manage room blocks"
                        >
                          <div className="flex items-center gap-2">
                            <span className={cn('h-2 w-2 rounded-full shrink-0', getRoomStatusDot(room.status, room.housekeepingStatus))} />
                            <span className="text-xs font-bold text-white truncate">
                              {formatRoomNumber(room.number)}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5 truncate pl-4">
                            {String(room.housekeepingStatus || room.status || '').replace(/_/g, ' ')}
                          </p>
                        </div>

                        {/* Timeline cells + overlaid bars */}
                        <div className="relative flex" style={{ width: timelineWidth, height: 52 }}>
                          {days.map((day) => {
                            const isToday = isSameDay(day, today);
                            const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                            return (
                              <button
                                key={day.toISOString()}
                                type="button"
                                onClick={() => setBlockRoom({ id: room.id, number: room.number })}
                                title={`Room ${formatRoomNumber(room.number)} · ${format(day, 'EEE d MMM')} — click to block room`}
                                style={{ width: COL_WIDTH_PX }}
                                className={cn(
                                  'h-full shrink-0 border-r border-white/[0.04] hover:bg-[#E5C17B]/[0.06] transition',
                                  isToday ? 'bg-[#E5C17B]/[0.05]' : isWeekend ? 'bg-white/[0.012]' : '',
                                )}
                              />
                            );
                          })}

                          {/* Room Block bars */}
                          {roomBlocks.map((block) => {
                            const startOffset = Math.max(0, differenceInCalendarDays(block._start, rangeStart));
                            const endOffset = Math.min(rangeDays, differenceInCalendarDays(block._end, rangeStart) + 1);
                            const span = Math.max(1, endOffset - startOffset);
                            return (
                              <button
                                key={`blk-${block.id}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setBlockRoom({ id: room.id, number: room.number });
                                }}
                                style={{
                                  left: startOffset * COL_WIDTH_PX + 2,
                                  width: span * COL_WIDTH_PX - 4,
                                }}
                                title={`${block.type}: ${block.reason} (${block.startDate} → ${block.endDate})`}
                                className="absolute top-2 bottom-2 z-10 flex items-center gap-1.5 overflow-hidden rounded-lg border border-amber-500/55 bg-amber-500/20 px-2 text-left text-[10px] font-bold text-amber-200 hover:bg-amber-500/30 transition"
                              >
                                <Ban className="h-3 w-3 shrink-0" />
                                <span className="truncate">
                                  {String(block.type || 'BLOCK').replace(/_/g, ' ')} · {block.reason}
                                </span>
                              </button>
                            );
                          })}

                          {/* Reservation bars */}
                          {roomReservations.map((res) => {
                            const startOffset = Math.max(0, differenceInCalendarDays(res._checkIn, rangeStart));
                            const endOffset = Math.min(rangeDays, differenceInCalendarDays(res._checkOut, rangeStart));
                            const span = Math.max(0.65, endOffset - startOffset);
                            const guest = res.primaryGuest || res.guest;
                            const alert = parseGuestAlert(guest?.preferences);
                            const isVip = Boolean(guest?.isVip);
                            const priorities = Array.isArray(res.priorities) ? res.priorities : [];
                            const topPriority = priorities.find((p: any) => p?.type && PRIORITY_META[p.type as ReservationPriorityTypeValue] && !(p.type === 'VIP' && isVip));

                            return (
                              <button
                                key={res.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedReservation(res);
                                }}
                                style={{
                                  left: startOffset * COL_WIDTH_PX + 2,
                                  width: Math.max(54, span * COL_WIDTH_PX - 4),
                                }}
                                title={`${getGuestName(res)} (${res.confirmationNumber || ''}) · ${format(res._checkIn, 'd MMM')} → ${format(res._checkOut, 'd MMM')}`}
                                className={cn(
                                  'absolute top-1.5 bottom-1.5 z-10 flex flex-col justify-center overflow-hidden rounded-lg border px-2 text-left shadow-sm transition',
                                  getStatusBarStyle(res.status, alert.isDoNotRent),
                                )}
                              >
                                <div className="flex items-center gap-1 min-w-0">
                                  {alert.isDoNotRent && <ShieldAlert className="h-3 w-3 shrink-0 text-rose-200" />}
                                  {isVip && <Crown className="h-3 w-3 shrink-0 text-[#F3DDA8]" />}
                                  <span className="truncate text-[11px] font-bold leading-tight">
                                    {getGuestName(res)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[9px] opacity-80 leading-tight mt-0.5 truncate">
                                  <span>{res.confirmationNumber || res.status}</span>
                                  {topPriority && (
                                    <span className="rounded bg-black/25 px-1 font-bold">
                                      {PRIORITY_META[topPriority.type as ReservationPriorityTypeValue]?.shortLabel}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Quick Reservation Actions Dialog */}
      <Dialog open={!!selectedReservation} onOpenChange={(open) => !open && setSelectedReservation(null)}>
        <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-md rounded-2xl">
          {selectedReservation && (() => {
            const guest = selectedReservation.primaryGuest || selectedReservation.guest;
            const alert = parseGuestAlert(guest?.preferences);
            const info = getReservationRoomInfo(selectedReservation);
            const statusUpper = String(selectedReservation.status || '').toUpperCase();
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
                    {getGuestName(selectedReservation)}
                    {guest?.isVip && <Crown className="h-4 w-4 text-[#E5C17B]" />}
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-4 mt-2 text-xs">
                  {alert.hasAlert && (
                    <div
                      className={cn(
                        'rounded-xl border p-3 space-y-1',
                        alert.isDoNotRent
                          ? 'border-rose-500/55 bg-rose-500/15 text-rose-100'
                          : 'border-amber-500/45 bg-amber-500/10 text-amber-100',
                      )}
                    >
                      <p className="font-bold uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        {alert.isDoNotRent ? 'Do Not Rent Flag' : alert.level}
                      </p>
                      {alert.reason && <p>{alert.reason}</p>}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-[#09090B] p-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">Room</p>
                      <p className="font-bold text-white mt-0.5">{info.roomNumber ? formatRoomNumber(info.roomNumber) : 'Unassigned'}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">Status</p>
                      <p className="font-bold text-[#E5C17B] mt-0.5">{statusUpper.replace(/_/g, ' ')}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">Check-In</p>
                      <p className="font-semibold text-slate-200 mt-0.5">
                        {selectedReservation._checkIn ? format(selectedReservation._checkIn, 'EEE d MMM yyyy') : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">Check-Out</p>
                      <p className="font-semibold text-slate-200 mt-0.5">
                        {selectedReservation._checkOut ? format(selectedReservation._checkOut, 'EEE d MMM yyyy') : '—'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const id = selectedReservation.id;
                        setSelectedReservation(null);
                        router.push(`/frontdesk/reservations/detail?id=${id}`);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E5C17B] px-3 py-2.5 text-xs font-bold text-[#09090B] hover:bg-[#f0cf8c] transition col-span-2"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open Full Reservation &amp; Folio
                    </button>

                    {(statusUpper === 'CONFIRMED' || statusUpper === 'CHECKED_IN') && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setReassignReservation(selectedReservation);
                            setSelectedReservation(null);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] transition"
                        >
                          <MapPin className="h-3.5 w-3.5 text-sky-300" /> Reassign Room
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setExtendReservation(selectedReservation);
                            setSelectedReservation(null);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] transition"
                        >
                          <CalendarClock className="h-3.5 w-3.5 text-[#E5C17B]" /> Extend Stay
                        </button>
                      </>
                    )}

                    {statusUpper === 'CONFIRMED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckInReservationId(selectedReservation.id);
                          setSelectedReservation(null);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition col-span-2"
                      >
                        <LogIn className="h-3.5 w-3.5" /> Check In Guest
                      </button>
                    )}

                    {statusUpper === 'CHECKED_IN' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckOutReservation(selectedReservation);
                          setSelectedReservation(null);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition col-span-2"
                      >
                        <LogOut className="h-3.5 w-3.5" /> Quick Checkout
                      </button>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Reused existing Front Desk dialogs */}
      <FrontDeskRoomBlockDialog
        open={!!blockRoom}
        onOpenChange={(open) => {
          if (!open) {
            setBlockRoom(null);
            void refreshAll();
          }
        }}
        propertyId={propertyId}
        room={blockRoom}
      />

      {reassignReservation && (
        <FrontDeskReassignRoomDialog
          reservation={{ ...reassignReservation, propertyId: reassignReservation.propertyId || propertyId }}
          open={!!reassignReservation}
          onOpenChange={(open) => {
            if (!open) {
              setReassignReservation(null);
              void refreshAll();
            }
          }}
        />
      )}

      {extendReservation && (
        <FrontDeskExtendStayDialog
          reservation={extendReservation}
          open={!!extendReservation}
          onOpenChange={(open) => {
            if (!open) {
              setExtendReservation(null);
              void refreshAll();
            }
          }}
        />
      )}

      {checkInReservationId && (
        <FrontDeskCheckInDialog
          open={!!checkInReservationId}
          onOpenChange={(open) => {
            if (!open) {
              setCheckInReservationId(null);
              void refreshAll();
            }
          }}
          reservationId={checkInReservationId}
          propertyId={propertyId}
        />
      )}

      {checkOutReservation && (
        <FrontDeskQuickCheckoutDialog
          open={!!checkOutReservation}
          onOpenChange={(open) => {
            if (!open) {
              setCheckOutReservation(null);
              void refreshAll();
            }
          }}
          propertyId={propertyId}
          initialReservation={checkOutReservation}
        />
      )}
    </div>
  );
}
