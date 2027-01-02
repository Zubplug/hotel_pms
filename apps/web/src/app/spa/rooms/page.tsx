'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  Armchair,
  Check,
  DoorOpen,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { generateSpaCode } from '@/lib/spa/code-gen';
import {
  SPA_RESOURCE_KINDS,
  SPA_RESOURCE_KIND_LABELS,
  SPA_ROOM_TYPES,
  SPA_ROOM_TYPE_LABELS,
  type SpaResourceKind,
} from '@hotel-pms/types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect, type SpaSelectOption } from '@/components/spa/admin/SpaSelect';
import { cn } from '@/lib/utils';

type RoomItem = {
  id: string;
  name: string;
  code: string;
  roomType: string;
  capacity: number;
  status: string;
  turnaroundMinutes: number;
  isActive: boolean;
};

type EquipmentItem = {
  id: string;
  name: string;
  serialCode: string | null;
  quantity: number;
  extraFee?: string | number;
  status: string;
  isActive?: boolean;
};

type ResourceItem = {
  id: string;
  name: string;
  code: string;
  kind: string;
  capacity: number;
  status: string;
  turnaroundMinutes: number;
  isActive: boolean;
  legacyRoomId?: string | null;
};

type CreateKind = 'ROOM' | 'RESOURCE' | 'EQUIPMENT';
type ViewTab = 'ALL' | 'ROOMS' | 'STATIONS' | 'EQUIPMENT';

const ROOM_STATUSES = ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE'] as const;

const STATUS_BADGE: Record<string, string> = {
  AVAILABLE: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
  OCCUPIED: 'border-rose-400/30 bg-rose-500/10 text-rose-200',
  CLEANING: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
  MAINTENANCE: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
};

const CREATE_OPTIONS: Array<{
  key: CreateKind;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'ROOM', label: 'Treatment Room', desc: 'Private suites & spa rooms', icon: DoorOpen },
  { key: 'RESOURCE', label: 'Station / Chair', desc: 'Hair, barber, nail & lash', icon: Armchair },
  { key: 'EQUIPMENT', label: 'Equipment', desc: 'Warmers, steamers & tools', icon: Wrench },
];

export default function SpaRoomsPage() {
  const { provider } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState('');
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filters
  const [viewTab, setViewTab] = useState<ViewTab>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Popup modal
  const [modalOpen, setModalOpen] = useState(false);
  const [createKind, setCreateKind] = useState<CreateKind>('ROOM');

  const [roomForm, setRoomForm] = useState({
    name: '',
    roomType: 'SINGLE',
    capacity: 1,
    turnaroundMinutes: 15,
  });

  const [resourceForm, setResourceForm] = useState({
    name: '',
    kind: 'HAIR_CHAIR' as SpaResourceKind,
    capacity: 1,
    turnaroundMinutes: 15,
  });

  const [eqForm, setEqForm] = useState({
    name: '',
    quantity: 1,
    extraFee: 0,
  });

  const loadData = useCallback(async () => {
    const cached = getSpaViewCache<any>('spa_catalog_resources');
    if (cached) {
      setLocationId(cached.defaultLocationId || '');
      setRooms(cached.rooms ?? []);
      setEquipment(cached.equipment ?? []);
      setResources(cached.resources ?? []);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      if (!cached) toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setRooms(res.data.rooms ?? []);
      setEquipment(res.data.equipment ?? []);
      setResources(res.data.resources ?? []);
      setSpaViewCache('spa_catalog_resources', res.data);
    }
    setLoading(false);
  }, [provider]);

  useSpaPageLoading(loading && rooms.length === 0 && resources.length === 0);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreateModal(kind: CreateKind) {
    setCreateKind(kind);
    setModalOpen(true);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) {
      toast.error('Please configure a Spa location in Settings first.');
      return;
    }

    setSaving(true);
    if (createKind === 'ROOM') {
      const autoCode = generateSpaCode('RM', roomForm.name, rooms.map((r) => r.code));
      const res = await provider.spa.mutateSetup('rooms', 'POST', {
        kind: 'ROOM',
        spaLocationId: locationId,
        name: roomForm.name.trim(),
        code: autoCode,
        roomType: roomForm.roomType,
        capacity: Number(roomForm.capacity),
        turnaroundMinutes: Number(roomForm.turnaroundMinutes),
      });
      setSaving(false);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Treatment room created');
      setRoomForm({ name: '', roomType: 'SINGLE', capacity: 1, turnaroundMinutes: 15 });
      setModalOpen(false);
      await loadData();
      return;
    }

    if (createKind === 'RESOURCE') {
      const kindPrefix =
        resourceForm.kind
          .split('_')
          .map((part) => part[0] || '')
          .join('')
          .slice(0, 3) || 'ST';
      const autoCode = generateSpaCode(kindPrefix, resourceForm.name, resources.map((r) => r.code));
      const res = await provider.spa.mutateSetup('resources', 'POST', {
        spaLocationId: locationId,
        name: resourceForm.name.trim(),
        code: autoCode,
        kind: resourceForm.kind,
        capacity: Number(resourceForm.capacity),
        turnaroundMinutes: Number(resourceForm.turnaroundMinutes),
      });
      setSaving(false);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(`${SPA_RESOURCE_KIND_LABELS[resourceForm.kind]} created`);
      setResourceForm({ name: '', kind: 'HAIR_CHAIR', capacity: 1, turnaroundMinutes: 15 });
      setModalOpen(false);
      await loadData();
      return;
    }

    const res = await provider.spa.mutateSetup('rooms', 'POST', {
      kind: 'EQUIPMENT',
      spaLocationId: locationId,
      name: eqForm.name.trim(),
      serialCode: null,
      quantity: Number(eqForm.quantity),
      extraFee: Number(eqForm.extraFee || 0),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Equipment added');
    setEqForm({ name: '', quantity: 1, extraFee: 0 });
    setModalOpen(false);
    await loadData();
  }

  async function updateRoomStatus(roomId: string, status: string) {
    const res = await provider.spa.updateRoomStatus(roomId, status as any);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Room marked ${status}`);
    await loadData();
  }

  const [editTarget, setEditTarget] = useState<
    | { kind: 'ROOM'; item: RoomItem }
    | { kind: 'RESOURCE'; item: ResourceItem }
    | { kind: 'EQUIPMENT'; item: EquipmentItem }
    | null
  >(null);
  const [editForm, setEditForm] = useState({
    name: '',
    roomType: 'SINGLE',
    resourceKind: 'HAIR_CHAIR',
    capacity: 1,
    turnaroundMinutes: 15,
    quantity: 1,
    extraFee: 0,
  });
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: CreateKind;
    id: string;
    name: string;
    isActive: boolean;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openEditRoom(rm: RoomItem) {
    setEditTarget({ kind: 'ROOM', item: rm });
    setEditForm({
      name: rm.name,
      roomType: rm.roomType,
      resourceKind: 'HAIR_CHAIR',
      capacity: rm.capacity,
      turnaroundMinutes: rm.turnaroundMinutes,
      quantity: 1,
      extraFee: 0,
    });
  }

  function openEditResource(resItem: ResourceItem) {
    setEditTarget({ kind: 'RESOURCE', item: resItem });
    setEditForm({
      name: resItem.name,
      roomType: 'SINGLE',
      resourceKind: resItem.kind,
      capacity: resItem.capacity,
      turnaroundMinutes: resItem.turnaroundMinutes,
      quantity: 1,
      extraFee: 0,
    });
  }

  function openEditEquipment(eq: EquipmentItem) {
    setEditTarget({ kind: 'EQUIPMENT', item: eq });
    setEditForm({
      name: eq.name,
      roomType: 'SINGLE',
      resourceKind: 'HAIR_CHAIR',
      capacity: 1,
      turnaroundMinutes: 15,
      quantity: eq.quantity,
      extraFee: Number(eq.extraFee ?? 0),
    });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget || !editForm.name.trim()) return;
    setSaving(true);
    let res: { data: any; error: string | null };
    if (editTarget.kind === 'ROOM') {
      res = await provider.spa.mutateSetup('rooms', 'PATCH', {
        kind: 'ROOM',
        id: editTarget.item.id,
        name: editForm.name.trim(),
        roomType: editForm.roomType,
        capacity: Number(editForm.capacity),
        turnaroundMinutes: Number(editForm.turnaroundMinutes),
      });
    } else if (editTarget.kind === 'RESOURCE') {
      res = await provider.spa.mutateSetup('resources', 'PATCH', {
        id: editTarget.item.id,
        name: editForm.name.trim(),
        kind: editForm.resourceKind,
        capacity: Number(editForm.capacity),
        turnaroundMinutes: Number(editForm.turnaroundMinutes),
      });
    } else {
      res = await provider.spa.mutateSetup('rooms', 'PATCH', {
        kind: 'EQUIPMENT',
        id: editTarget.item.id,
        name: editForm.name.trim(),
        quantity: Number(editForm.quantity),
        extraFee: Number(editForm.extraFee || 0),
      });
    }
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`${editForm.name.trim()} updated`);
    setEditTarget(null);
    await loadData();
  }

  async function toggleFacilityActive(kind: CreateKind, id: string, name: string, currentlyActive: boolean) {
    const endpoint = kind === 'RESOURCE' ? 'resources' : 'rooms';
    const body =
      kind === 'RESOURCE'
        ? { id, isActive: !currentlyActive }
        : { kind, id, isActive: !currentlyActive };
    const res = await provider.spa.mutateSetup(endpoint, 'PATCH', body);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(currentlyActive ? `${name} deactivated` : `${name} reactivated`);
    await loadData();
  }

  async function confirmDeleteFacility() {
    if (!deleteTarget) return;
    setDeleting(true);
    const endpoint = deleteTarget.kind === 'RESOURCE' ? 'resources' : 'rooms';
    const body =
      deleteTarget.kind === 'RESOURCE'
        ? { id: deleteTarget.id }
        : { kind: deleteTarget.kind, id: deleteTarget.id };
    const res = await provider.spa.mutateSetup(endpoint, 'DELETE', body);
    setDeleting(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const payload = res.data as { message?: string; deactivated?: boolean } | null;
    if (payload?.deactivated) {
      toast.info(payload.message || `${deleteTarget.name} deactivated to protect past booking history.`);
    } else {
      toast.success(payload?.message || `${deleteTarget.name} deleted.`);
    }
    setDeleteTarget(null);
    await loadData();
  }

  const availableCount = useMemo(() => rooms.filter((r) => r.status === 'AVAILABLE').length, [rooms]);

  const normalizedQ = searchQuery.trim().toLowerCase();
  const filteredRooms = useMemo(
    () =>
      !normalizedQ
        ? rooms
        : rooms.filter((rm) =>
            `${rm.name} ${rm.code} ${rm.roomType} ${rm.status}`.toLowerCase().includes(normalizedQ),
          ),
    [rooms, normalizedQ],
  );
  const filteredResources = useMemo(
    () =>
      !normalizedQ
        ? resources
        : resources.filter((resItem) =>
            `${resItem.name} ${resItem.code} ${resItem.kind} ${SPA_RESOURCE_KIND_LABELS[resItem.kind as SpaResourceKind] || ''} ${resItem.status}`
              .toLowerCase()
              .includes(normalizedQ),
          ),
    [resources, normalizedQ],
  );
  const filteredEquipment = useMemo(
    () =>
      !normalizedQ
        ? equipment
        : equipment.filter((eq) =>
            `${eq.name} ${eq.serialCode || ''} ${eq.status}`.toLowerCase().includes(normalizedQ),
          ),
    [equipment, normalizedQ],
  );

  const roomTypeOptions: SpaSelectOption[] = useMemo(
    () => SPA_ROOM_TYPES.map((rt) => ({ value: rt, label: SPA_ROOM_TYPE_LABELS[rt] })),
    [],
  );

  const resourceKindOptions: SpaSelectOption[] = useMemo(
    () => SPA_RESOURCE_KINDS.map((k) => ({ value: k, label: SPA_RESOURCE_KIND_LABELS[k] })),
    [],
  );

  const roomStatusOptions: SpaSelectOption[] = useMemo(
    () =>
      ROOM_STATUSES.map((st) => ({
        value: st,
        label: st.charAt(0) + st.slice(1).toLowerCase(),
      })),
    [],
  );

  const modalTitle =
    createKind === 'ROOM'
      ? 'Add Treatment Room'
      : createKind === 'RESOURCE'
        ? 'Add Station or Chair'
        : 'Add Portable Equipment';

  const modalSubtitle =
    createKind === 'ROOM'
      ? 'Private massage, facial, couples or hydrotherapy suites.'
      : createKind === 'RESOURCE'
        ? 'Hair chairs, barber chairs, nail stations, lash beds & makeup desks.'
        : 'Shared warmers, steamers, lamps & optional add-on fee devices.';

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Facility & Station Setup"
        title="Rooms, Stations & Equipment"
        description="Manage treatment suites, salon/barber chairs, nail stations, turnaround times, live room status, and shared spa equipment."
        actions={
          <button
            type="button"
            onClick={() => openCreateModal(viewTab === 'STATIONS' ? 'RESOURCE' : viewTab === 'EQUIPMENT' ? 'EQUIPMENT' : 'ROOM')}
            disabled={!locationId}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add Facility
          </button>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SpaKpiCard label="Treatment Rooms" value={rooms.length} sublabel="Configured suites" icon={DoorOpen} tone="sky" />
        <SpaKpiCard label="Ready Now" value={availableCount} sublabel="Available for booking" icon={Sparkles} tone="teal" />
        <SpaKpiCard label="Salon Stations" value={resources.length} sublabel="Chairs & nail beds" icon={Armchair} tone="rose" />
        <SpaKpiCard label="Equipment Items" value={equipment.length} sublabel="Shared tools & warmers" icon={Wrench} tone="gold" />
      </div>

      {/* Search & View Tabs */}
      <div className="w-full min-w-0 space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-3.5 sm:p-4">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search room, chair, station type, code, or equipment…"
            className="h-9 w-full min-w-0 rounded-xl border border-white/[0.09] bg-[#08111e] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/50"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'ALL', label: `All (${rooms.length + resources.length + equipment.length})` },
              { key: 'ROOMS', label: `Treatment Rooms (${rooms.length})` },
              { key: 'STATIONS', label: `Stations & Chairs (${resources.length})` },
              { key: 'EQUIPMENT', label: `Equipment (${equipment.length})` },
            ] as Array<{ key: ViewTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setViewTab(tab.key)}
              className={cn(
                'rounded-full border px-3 py-1 text-[11px] font-semibold transition',
                viewTab === tab.key
                  ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                  : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Directory Sections */}
      <div className="min-w-0 space-y-5">
        {(viewTab === 'ALL' || viewTab === 'ROOMS') && (
          <SpaSectionCard
            title={`Treatment Rooms (${filteredRooms.length})`}
            subtitle="Update live room availability status"
            icon={DoorOpen}
            action={
              <button
                type="button"
                onClick={() => openCreateModal('ROOM')}
                disabled={!locationId}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.11] bg-[#08111e] px-2.5 py-1.5 text-[11px] font-semibold text-[#f0c0ca] transition hover:bg-white/[0.06] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Room
              </button>
            }
          >
            {loading ? (
              <div className="space-y-2 animate-pulse">
                {[1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-xl border border-white/[0.06] bg-[#08111e]" />
                ))}
              </div>
            ) : filteredRooms.length === 0 ? (
              <SpaEmptyState
                compact
                icon={DoorOpen}
                title={normalizedQ ? 'No matching rooms' : 'No treatment rooms yet'}
                description="Add private massage, facial, couples or hydrotherapy suites."
                action={
                  !normalizedQ ? (
                    <button
                      type="button"
                      onClick={() => openCreateModal('ROOM')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-3.5 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Treatment Room
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {filteredRooms.map((rm) => (
                  <div
                    key={rm.id}
                    className={cn(
                      'flex min-w-0 flex-col gap-3 rounded-xl border bg-[#08111e] p-3.5 transition',
                      rm.isActive ? 'border-white/[0.07]' : 'border-white/[0.04] opacity-70',
                    )}
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-words text-sm font-semibold text-white">{rm.name}</span>
                          <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                            {rm.code}
                          </span>
                          {!rm.isActive && (
                            <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              Inactive
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          {rm.roomType.replace(/_/g, ' ')} · Capacity {rm.capacity} · {rm.turnaroundMinutes}m turnaround
                        </p>
                      </div>
                      <div className="w-full shrink-0 sm:w-40">
                        <SpaSelect
                          size="sm"
                          value={rm.status}
                          onValueChange={(val) => void updateRoomStatus(rm.id, val)}
                          options={roomStatusOptions}
                          searchable={false}
                          aria-label={`Status for ${rm.name}`}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-white/[0.06] pt-2.5">
                      <button
                        type="button"
                        onClick={() => openEditRoom(rm)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.09]"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleFacilityActive('ROOM', rm.id, rm.name, rm.isActive)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                          rm.isActive
                            ? 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                            : 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
                        )}
                      >
                        {rm.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'ROOM', id: rm.id, name: rm.name, isActive: rm.isActive })}
                        aria-label={`Delete ${rm.name}`}
                        className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 transition hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        )}

        {(viewTab === 'ALL' || viewTab === 'STATIONS') && (
          <SpaSectionCard
            title={`Stations & Salon Resources (${filteredResources.length})`}
            subtitle="Hair chairs, barber chairs, nail stations, lash beds & makeup desks"
            icon={Armchair}
            action={
              <button
                type="button"
                onClick={() => openCreateModal('RESOURCE')}
                disabled={!locationId}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.11] bg-[#08111e] px-2.5 py-1.5 text-[11px] font-semibold text-[#f0c0ca] transition hover:bg-white/[0.06] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Station
              </button>
            }
          >
            {loading ? (
              <div className="space-y-2 animate-pulse">
                {[1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-xl border border-white/[0.06] bg-[#08111e]" />
                ))}
              </div>
            ) : filteredResources.length === 0 ? (
              <SpaEmptyState
                compact
                icon={Armchair}
                title={normalizedQ ? 'No matching stations' : 'No salon stations yet'}
                description="Add chairs, nail tables, lash beds, or makeup desks for accurate scheduling."
                action={
                  !normalizedQ ? (
                    <button
                      type="button"
                      onClick={() => openCreateModal('RESOURCE')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#d894a3]/35 bg-[#d894a3]/15 px-3.5 py-2 text-xs font-semibold text-[#f0c0ca] hover:bg-[#d894a3]/25"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Station / Chair
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredResources.map((resItem) => (
                  <div
                    key={resItem.id}
                    className={cn(
                      'flex min-w-0 flex-col gap-2.5 rounded-xl border bg-[#08111e] p-3.5 text-xs transition',
                      resItem.isActive ? 'border-white/[0.07]' : 'border-white/[0.04] opacity-70',
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="break-words text-sm font-semibold text-white">{resItem.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {SPA_RESOURCE_KIND_LABELS[resItem.kind as SpaResourceKind] || resItem.kind} ·{' '}
                        <span className="font-mono text-slate-300">{resItem.code}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                            STATUS_BADGE[resItem.status] || 'border-white/[0.1] bg-white/[0.05] text-slate-300',
                          )}
                        >
                          {resItem.status}
                        </span>
                        <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                          {resItem.legacyRoomId ? 'ROOM-LINKED' : 'STATION'}
                        </span>
                        {!resItem.isActive && (
                          <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            Inactive
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-white/[0.06] pt-2">
                      <button
                        type="button"
                        onClick={() => openEditResource(resItem)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.09]"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleFacilityActive('RESOURCE', resItem.id, resItem.name, resItem.isActive)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                          resItem.isActive
                            ? 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                            : 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
                        )}
                      >
                        {resItem.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'RESOURCE', id: resItem.id, name: resItem.name, isActive: resItem.isActive })}
                        aria-label={`Delete ${resItem.name}`}
                        className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 transition hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        )}

        {(viewTab === 'ALL' || viewTab === 'EQUIPMENT') && (
          <SpaSectionCard
            title={`Portable Equipment (${filteredEquipment.length})`}
            subtitle="Tracked warmers, steamers, lamps & add-on fee devices"
            icon={Wrench}
            action={
              <button
                type="button"
                onClick={() => openCreateModal('EQUIPMENT')}
                disabled={!locationId}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.11] bg-[#08111e] px-2.5 py-1.5 text-[11px] font-semibold text-[#f0c0ca] transition hover:bg-white/[0.06] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Equipment
              </button>
            }
          >
            {loading ? (
              <div className="space-y-2 animate-pulse">
                {[1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-xl border border-white/[0.06] bg-[#08111e]" />
                ))}
              </div>
            ) : filteredEquipment.length === 0 ? (
              <SpaEmptyState
                compact
                icon={Wrench}
                title={normalizedQ ? 'No matching equipment' : 'No portable equipment tracked yet'}
                description="Track shared tools like hot stone warmers or facial steamers."
                action={
                  !normalizedQ ? (
                    <button
                      type="button"
                      onClick={() => openCreateModal('EQUIPMENT')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/[0.12]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Equipment
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredEquipment.map((eq) => {
                  const active = eq.isActive !== false;
                  return (
                    <div
                      key={eq.id}
                      className={cn(
                        'flex min-w-0 flex-col gap-2.5 rounded-xl border bg-[#08111e] p-3.5 text-xs transition',
                        active ? 'border-white/[0.07]' : 'border-white/[0.04] opacity-70',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="break-words text-sm font-semibold text-white">{eq.name}</p>
                            {!active && (
                              <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                                Inactive
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            Qty: {eq.quantity} · Status: {eq.status}
                          </p>
                        </div>
                        {Number(eq.extraFee ?? 0) > 0 && (
                          <span className="shrink-0 rounded-md border border-[#d4a853]/30 bg-[#d4a853]/15 px-2 py-0.5 font-semibold text-[#e5c177] tabular-nums">
                            +₦{Number(eq.extraFee).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          onClick={() => openEditEquipment(eq)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.09]"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleFacilityActive('EQUIPMENT', eq.id, eq.name, active)}
                          className={cn(
                            'rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                            active
                              ? 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                              : 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
                          )}
                        >
                          {active ? 'Deactivate' : 'Reactivate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: 'EQUIPMENT', id: eq.id, name: eq.name, isActive: active })}
                          aria-label={`Delete ${eq.name}`}
                          className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 transition hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SpaSectionCard>
        )}
      </div>

      {/* Edit Room / Station / Equipment Modal */}
      <SpaModal
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open && !saving) setEditTarget(null);
        }}
        eyebrow="Edit Facility"
        title={editTarget ? `Edit "${editTarget.item.name}"` : 'Edit Facility'}
        subtitle="Changes save immediately and sync to booking schedules and Spa POS."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditTarget(null)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="spa-facility-edit-form"
              disabled={saving}
              className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-bold text-[#15080d] hover:brightness-105 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <form id="spa-facility-edit-form" onSubmit={(e) => void saveEdit(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-300">Name</label>
            <input
              required
              value={editForm.name}
              onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
            />
          </div>

          {editTarget?.kind === 'ROOM' && (
            <>
              <div>
                <label className="mb-1 block font-semibold text-slate-300">Room Type</label>
                <SpaSelect
                  size="sm"
                  value={editForm.roomType}
                  onValueChange={(val) => setEditForm((f) => ({ ...f, roomType: val }))}
                  searchable={false}
                  options={SPA_ROOM_TYPES.map((t) => ({
                    value: t,
                    label: SPA_ROOM_TYPE_LABELS[t] || t,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={editForm.capacity}
                    onChange={(e) => setEditForm((f) => ({ ...f, capacity: Number(e.target.value) }))}
                    className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">Turnaround (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={editForm.turnaroundMinutes}
                    onChange={(e) => setEditForm((f) => ({ ...f, turnaroundMinutes: Number(e.target.value) }))}
                    className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              </div>
            </>
          )}

          {editTarget?.kind === 'RESOURCE' && (
            <>
              <div>
                <label className="mb-1 block font-semibold text-slate-300">Station Type</label>
                <SpaSelect
                  size="sm"
                  value={editForm.resourceKind}
                  onValueChange={(val) => setEditForm((f) => ({ ...f, resourceKind: val }))}
                  options={SPA_RESOURCE_KINDS.map((k) => ({
                    value: k,
                    label: SPA_RESOURCE_KIND_LABELS[k] || k,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={editForm.capacity}
                    onChange={(e) => setEditForm((f) => ({ ...f, capacity: Number(e.target.value) }))}
                    className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">Turnaround (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={editForm.turnaroundMinutes}
                    onChange={(e) => setEditForm((f) => ({ ...f, turnaroundMinutes: Number(e.target.value) }))}
                    className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              </div>
            </>
          )}

          {editTarget?.kind === 'EQUIPMENT' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-300">Quantity</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={editForm.quantity}
                  onChange={(e) => setEditForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
                  className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-300">Add-On Fee (₦)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editForm.extraFee}
                  onChange={(e) => setEditForm((f) => ({ ...f, extraFee: Number(e.target.value) }))}
                  className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                />
              </div>
            </div>
          )}
        </form>
      </SpaModal>

      {/* Delete / Deactivate Confirmation Modal */}
      <SpaModal
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        eyebrow="Facility Removal"
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : 'Delete Facility'}
        subtitle="If this item has never been booked, it will be permanently deleted. If it has past booking history, it will be safely deactivated instead."
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] disabled:opacity-50"
            >
              Cancel
            </button>
            {deleteTarget?.isActive && (
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  await toggleFacilityActive(target.kind, target.id, target.name, true);
                }}
                className="rounded-xl border border-amber-400/35 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
              >
                Deactivate Instead
              </button>
            )}
            <button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDeleteFacility()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? 'Removing…' : 'Confirm Delete'}
            </button>
          </div>
        }
      >
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.07] p-3.5 text-xs leading-relaxed text-rose-100/90">
          Deactivating immediately removes it from new bookings while protecting all historical appointments and reports.
        </div>
      </SpaModal>

      {/* Add Room / Station / Equipment Popup Modal */}
      <SpaModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        eyebrow="Facility Setup"
        title={modalTitle}
        subtitle={modalSubtitle}
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-facility-form"
              disabled={saving || !locationId}
              className="rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
            >
              {saving
                ? 'Saving…'
                : createKind === 'ROOM'
                  ? 'Save Treatment Room'
                  : createKind === 'RESOURCE'
                    ? 'Save Station'
                    : 'Save Equipment'}
            </button>
          </div>
        }
      >
        <form id="add-facility-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {/* Type Switcher */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {CREATE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = createKind === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setCreateKind(opt.key)}
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition sm:flex-col sm:gap-1.5',
                    selected
                      ? 'border-[#d894a3]/60 bg-[#d894a3]/[0.14] ring-1 ring-[#d894a3]/25'
                      : 'border-white/[0.08] bg-[#0c1624] hover:border-white/[0.16]',
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                        selected
                          ? 'border-[#d894a3]/40 bg-[#d894a3]/20 text-[#f0c0ca]'
                          : 'border-white/[0.08] bg-[#08111e] text-slate-400',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#d894a3]" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">{opt.label}</p>
                    <p className="text-[10px] text-slate-400">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {createKind === 'ROOM' && (
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">Room Name *</label>
                  <span className="rounded-md border border-white/[0.08] bg-[#08111e] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                    Code auto-generated
                  </span>
                </div>
                <input
                  required
                  value={roomForm.name}
                  onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                  placeholder="e.g. Serenity Suite 1"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Room Type</label>
                <SpaSelect
                  value={roomForm.roomType}
                  onValueChange={(val) => setRoomForm({ ...roomForm, roomType: val })}
                  options={roomTypeOptions}
                  searchable={false}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={roomForm.capacity}
                    onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Turnaround (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={roomForm.turnaroundMinutes}
                    onChange={(e) => setRoomForm({ ...roomForm, turnaroundMinutes: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              </div>
            </div>
          )}

          {createKind === 'RESOURCE' && (
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">Station / Chair Name *</label>
                  <span className="rounded-md border border-white/[0.08] bg-[#08111e] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                    Code auto-generated
                  </span>
                </div>
                <input
                  required
                  value={resourceForm.name}
                  onChange={(e) => setResourceForm({ ...resourceForm, name: e.target.value })}
                  placeholder="e.g. Barber Chair 1, Nail Table 2"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Station Type</label>
                <SpaSelect
                  value={resourceForm.kind}
                  onValueChange={(val) => setResourceForm({ ...resourceForm, kind: val as SpaResourceKind })}
                  options={resourceKindOptions}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={resourceForm.capacity}
                    onChange={(e) => setResourceForm({ ...resourceForm, capacity: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Turnaround (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={resourceForm.turnaroundMinutes}
                    onChange={(e) => setResourceForm({ ...resourceForm, turnaroundMinutes: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              </div>
            </div>
          )}

          {createKind === 'EQUIPMENT' && (
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Equipment Name *</label>
                <input
                  required
                  value={eqForm.name}
                  onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })}
                  placeholder="e.g. Hot Stone Warmer, Facial Steamer"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    value={eqForm.quantity}
                    onChange={(e) => setEqForm({ ...eqForm, quantity: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Optional Add-On Fee (₦)</label>
                  <input
                    type="number"
                    min={0}
                    value={eqForm.extraFee}
                    onChange={(e) => setEqForm({ ...eqForm, extraFee: Number(e.target.value) })}
                    placeholder="0"
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              </div>
            </div>
          )}
        </form>
      </SpaModal>
    </div>
  );
}
