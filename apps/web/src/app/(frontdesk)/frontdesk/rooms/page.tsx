'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BedDouble,
  DoorOpen,
  Key,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Wind,
} from 'lucide-react';
import { formatRoomNumber } from '@/lib/format-room';
import { FrontDeskRoomStatusDialog } from '@/components/frontdesk/FrontDeskRoomStatusDialog';
import { FrontDeskOccupiedRoomDialog } from '@/components/frontdesk/FrontDeskOccupiedRoomDialog';
import { FrontDeskRoomBlockDialog } from '@/components/frontdesk/FrontDeskRoomBlockDialog';
import {
  FrontDeskEmptyState,
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
  FrontDeskStatusBadge,
} from '@/components/frontdesk/frontdesk-ui';
import { cn } from '@/lib/utils';

interface Room {
  id: string;
  number: string;
  status: string;
  housekeepingStatus: string;
  roomType: { name: string; code: string };
  floor: { name: string; number: number };
  building: { name: string };
}

export default function FrontDeskRoomsPage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [blockRoom, setBlockRoom] = useState<Room | null>(null);

  const { provider } = useLodgeCoreProvider();

  const { data, isLoading } = useQuery({
    queryKey: ['frontdesk', 'rooms', propertyId, { filter: activeFilter }],
    queryFn: async () => {
      const params: Record<string, string> = {
        page: '1',
        pageSize: '100',
        ...(activeFilter !== 'ALL' && activeFilter !== 'DIRTY' && activeFilter !== 'CLEAN'
          ? { status: activeFilter }
          : {}),
        ...(activeFilter === 'DIRTY' ? { housekeepingStatus: 'DIRTY' } : {}),
        ...(activeFilter === 'CLEAN' ? { housekeepingStatus: 'CLEAN' } : {}),
      };
      return await provider.rooms.list(propertyId, params);
    },
    enabled: !!propertyId,
  });

  const rawData = data as Room[] | { data?: Room[] } | undefined;
  const rooms: Room[] = Array.isArray(rawData) ? rawData : rawData?.data ?? [];

  const filteredRooms = rooms.filter((room) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      room.number.toLowerCase().includes(q) ||
      formatRoomNumber(room.number).toLowerCase().includes(q) ||
      (room.roomType?.name ?? '').toLowerCase().includes(q)
    );
  });

  const roomMetrics = {
    total: rooms.length,
    available: rooms.filter((room) => room.status === 'AVAILABLE').length,
    occupied: rooms.filter((room) => room.status === 'OCCUPIED').length,
    service: rooms.filter(
      (room) =>
        ['DIRTY', 'MAINTENANCE', 'OUT_OF_ORDER'].includes(room.status) ||
        ['DIRTY', 'IN_PROGRESS'].includes(room.housekeepingStatus)
    ).length,
  };

  const getHousekeepingIcon = (status: string) => {
    switch (status) {
      case 'CLEAN':
        return <Sparkles className="h-3.5 w-3.5 text-emerald-300" />;
      case 'DIRTY':
        return <Wind className="h-3.5 w-3.5 text-rose-300" />;
      case 'IN_PROGRESS':
        return <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />;
      case 'INSPECTED':
        return <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" />;
      default:
        return <Sparkles className="h-3.5 w-3.5 text-slate-400" />;
    }
  };

  const getCardRing = (status: string) => {
    switch (status) {
      case 'AVAILABLE':
        return 'hover:border-emerald-400/40 hover:shadow-[0_16px_34px_rgba(16,185,129,0.12)]';
      case 'OCCUPIED':
        return 'hover:border-[#E5C17B]/45 hover:shadow-[0_16px_34px_rgba(229,193,123,0.14)]';
      case 'OUT_OF_ORDER':
      case 'MAINTENANCE':
        return 'border-rose-400/20 hover:border-rose-400/45';
      default:
        return 'hover:border-[#E5C17B]/30';
    }
  };

  const getKeycardStripe = (status: string) => {
    switch (status) {
      case 'AVAILABLE':
      case 'CLEAN':
        return 'from-emerald-400/80 via-emerald-400/20 to-transparent';
      case 'OCCUPIED':
        return 'from-[#E5C17B]/85 via-[#E5C17B]/25 to-transparent';
      case 'DIRTY':
      case 'CLEANING':
        return 'from-amber-400/80 via-amber-400/20 to-transparent';
      case 'OUT_OF_ORDER':
      case 'MAINTENANCE':
        return 'from-rose-400/80 via-rose-400/20 to-transparent';
      default:
        return 'from-white/25 via-white/5 to-transparent';
    }
  };

  return (
    <div className="min-h-full bg-[#09090B] pb-24 text-[#F8F6F0]">
      <FrontDeskHeroHeader
        eyebrow="Rooms & Live Inventory"
        title="Property Room Board"
        description="Inspect sellable inventory, occupied rooms, and housekeeping readiness across every building floor."
        pulseTone="gold"
        statusBadge={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            Live Inventory
          </span>
        }
        actions={
          <button
            type="button"
            onClick={() => goBack(router, '/frontdesk')}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.1] bg-[#14161D] px-4 text-xs font-semibold text-zinc-200 transition hover:border-[#E5C17B]/35 hover:bg-[#191C26] hover:text-[#F8F6F0]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Desk
          </button>
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <FrontDeskMetricTile
            label="Total Rooms"
            value={roomMetrics.total}
            helper="Configured property stock"
            icon={<BedDouble className="h-5 w-5" />}
            tone="slate"
          />
          <FrontDeskMetricTile
            label="Ready to Sell"
            value={roomMetrics.available}
            helper="Clean & available inventory"
            icon={<Key className="h-5 w-5" />}
            tone="emerald"
          />
          <FrontDeskMetricTile
            label="In-House Occupied"
            value={roomMetrics.occupied}
            helper="Active checked-in stays"
            icon={<DoorOpen className="h-5 w-5" />}
            tone="gold"
          />
          <FrontDeskMetricTile
            label="Service Queue"
            value={roomMetrics.service}
            helper="Dirty, maintenance, or OOO"
            icon={<Wind className="h-5 w-5" />}
            tone="amber"
          />
        </div>

        {/* Search & Status Filters */}
        <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#111216]/95 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_16px_40px_rgba(0,0,0,0.45)] sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by room number or room type…"
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#09090B] pl-10 pr-4 text-sm text-[#F8F6F0] placeholder:text-zinc-500 focus:border-[#E5C17B]/50 focus:outline-none focus:ring-2 focus:ring-[#E5C17B]/20"
            />
          </div>

          <div className="inline-flex flex-wrap gap-1.5 rounded-full border border-white/[0.08] bg-[#09090B] p-1">
            {[
              { id: 'ALL', label: 'All Rooms' },
              { id: 'AVAILABLE', label: 'Available' },
              { id: 'OCCUPIED', label: 'Occupied' },
              { id: 'DIRTY', label: 'Dirty' },
              { id: 'CLEAN', label: 'Clean' },
              { id: 'OUT_OF_ORDER', label: 'Out of Order' },
            ].map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => setActiveFilter(filter.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  activeFilter === filter.id
                    ? 'bg-[#E5C17B] text-[#09090B] shadow-sm'
                    : 'text-slate-400 hover:text-white'
                )}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        {/* Room Grid */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400">
            <Loader2 className="h-8 w-8 animate-spin text-[#E5C17B]" />
            <span className="mt-3 text-xs font-semibold uppercase tracking-[0.14em]">
              Loading Room Inventory…
            </span>
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#111216]">
            <FrontDeskEmptyState
              icon={<Key className="h-6 w-6" />}
              title="No matching rooms"
              description="Adjust your room status filter or search query to inspect other rooms."
            />
          </div>
        ) : (
          <div className="space-y-8">
            {Object.entries(
              filteredRooms.reduce((acc, room) => {
                const key = `${room.building?.name || 'Main Building'} · Floor ${
                  room.floor?.number ?? room.floor?.name ?? 'N/A'
                }`;
                if (!acc[key]) acc[key] = { floorNumber: room.floor?.number || 0, rooms: [] };
                acc[key].rooms.push(room);
                return acc;
              }, {} as Record<string, { floorNumber: number; rooms: Room[] }>)
            )
              .sort((a, b) => a[1].floorNumber - b[1].floorNumber)
              .map(([groupName, group]) => (
                <section key={groupName} className="space-y-4">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-2 rounded-full border border-[#E5C17B]/25 bg-[#111216] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#F3DDA8] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                      <BedDouble className="h-3.5 w-3.5 text-[#E5C17B]" />
                      {groupName}
                    </span>
                    <div className="h-px flex-1 bg-white/[0.07]" />
                    <span className="text-[11px] font-semibold text-zinc-500 tabular-nums">
                      {group.rooms.length} room{group.rooms.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {group.rooms
                      .sort((a, b) =>
                        a.number.localeCompare(b.number, undefined, { numeric: true })
                      )
                      .map((room) => (
                        <button
                          key={room.id}
                          type="button"
                          onClick={() => setSelectedRoom(room)}
                          className={cn(
                            'group relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_14px_30px_rgba(0,0,0,0.4)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#15171E]',
                            getCardRing(room.status)
                          )}
                        >
                          <div
                            className={cn(
                              'pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r',
                              getKeycardStripe(room.status)
                            )}
                          />
                          <div className="mb-4 flex w-full items-start justify-between gap-2">
                            <FrontDeskStatusBadge status={room.status} />
                            <span
                              title={`Housekeeping: ${room.housekeepingStatus}`}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171922]"
                            >
                              {getHousekeepingIcon(room.housekeepingStatus)}
                            </span>
                          </div>

                          <div className="mt-auto flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="font-mono text-2xl font-bold tracking-tight text-[#F8F6F0] transition-colors group-hover:text-[#F6DFB0] tabular-nums">
                                {formatRoomNumber(room.number)}
                              </h3>
                              <p className="mt-1 truncate text-xs font-medium text-zinc-400">
                                {room.roomType?.name ?? 'Standard Room'}
                              </p>
                            </div>
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                setBlockRoom(room);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setBlockRoom(room);
                                }
                              }}
                              title="Manage OOO / OOS room blocks"
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#171922] text-zinc-400 hover:border-rose-500/40 hover:text-rose-300 transition"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </span>
                          </div>
                        </button>
                      ))}
                  </div>
                </section>
              ))}
          </div>
        )}
      </div>

      <FrontDeskRoomStatusDialog
        room={selectedRoom}
        isOpen={Boolean(selectedRoom && !['OCCUPIED', 'RESERVED'].includes(selectedRoom.status))}
        onClose={() => setSelectedRoom(null)}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ['frontdesk', 'rooms'] });
        }}
      />

      <FrontDeskOccupiedRoomDialog
        room={selectedRoom}
        isOpen={Boolean(selectedRoom && ['OCCUPIED', 'RESERVED'].includes(selectedRoom.status))}
        onClose={() => setSelectedRoom(null)}
      />

      {propertyId && (
        <FrontDeskRoomBlockDialog
          open={Boolean(blockRoom)}
          onOpenChange={(open) => { if (!open) setBlockRoom(null); }}
          propertyId={propertyId}
          room={blockRoom}
        />
      )}
    </div>
  );
}
