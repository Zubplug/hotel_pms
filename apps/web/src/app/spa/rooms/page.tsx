'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { DoorOpen, Plus, Sparkles, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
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
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaSelectClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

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

const ROOM_STATUSES = ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE'] as const;

export default function SpaRoomsPage() {
  const { provider } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState('');
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [resourceForm, setResourceForm] = useState({
    name: '',
    code: '',
    kind: 'HAIR_CHAIR' as SpaResourceKind,
    capacity: 1,
    turnaroundMinutes: 15,
  });

  const [roomForm, setRoomForm] = useState({
    name: '',
    code: '',
    roomType: 'SINGLE',
    capacity: 1,
    turnaroundMinutes: 15,
  });

  const [eqForm, setEqForm] = useState({
    name: '',
    serialCode: '',
    quantity: 1,
    extraFee: 0,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setRooms(res.data.rooms ?? []);
      setEquipment(res.data.equipment ?? []);
      setResources(res.data.resources ?? []);
    }
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('rooms', 'POST', {
      kind: 'ROOM',
      spaLocationId: locationId,
      ...roomForm,
      capacity: Number(roomForm.capacity),
      turnaroundMinutes: Number(roomForm.turnaroundMinutes),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment room created');
    setRoomForm({ name: '', code: '', roomType: 'SINGLE', capacity: 1, turnaroundMinutes: 15 });
    await loadData();
  }

  async function handleCreateResource(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('resources', 'POST', {
      spaLocationId: locationId,
      name: resourceForm.name,
      code: resourceForm.code,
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
    setResourceForm({ name: '', code: '', kind: 'HAIR_CHAIR', capacity: 1, turnaroundMinutes: 15 });
    await loadData();
  }

  async function handleCreateEquipment(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('rooms', 'POST', {
      kind: 'EQUIPMENT',
      spaLocationId: locationId,
      name: eqForm.name,
      serialCode: eqForm.serialCode || null,
      quantity: Number(eqForm.quantity),
      extraFee: Number(eqForm.extraFee || 0),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Equipment added');
    setEqForm({ name: '', serialCode: '', quantity: 1, extraFee: 0 });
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

  const availableCount = rooms.filter((r) => r.status === 'AVAILABLE').length;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Facility & Station Setup"
        title="Rooms, Stations & Equipment"
        description="Manage room capacity, turnaround preparation times, salon/barber chairs, maintenance status, and portable spa equipment."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard label="Treatment Rooms" value={rooms.length} sublabel="Configured suites" icon={DoorOpen} tone="sky" />
        <SpaKpiCard label="Ready Now" value={availableCount} sublabel="Available for booking" icon={Sparkles} tone="teal" />
        <SpaKpiCard label="Salon Stations" value={resources.length} sublabel="Chairs & nail beds" icon={Plus} tone="rose" />
        <SpaKpiCard label="Equipment Items" value={equipment.length} sublabel="Shared tools & warmers" icon={Wrench} tone="gold" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.45fr]">
        <div className="space-y-6">
          <SpaSectionCard title="Add Treatment Room" subtitle="Private massage or facial suites" icon={Plus}>
            <form onSubmit={handleCreateRoom} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Room Name</label>
                  <input
                    required
                    value={roomForm.name}
                    onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                    placeholder="Serenity Suite 1"
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Code</label>
                  <input
                    required
                    value={roomForm.code}
                    onChange={(e) => setRoomForm({ ...roomForm, code: e.target.value })}
                    placeholder="RM-01"
                    className={`${spaInputClass} font-mono uppercase`}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Type</label>
                  <select
                    value={roomForm.roomType}
                    onChange={(e) => setRoomForm({ ...roomForm, roomType: e.target.value })}
                    className={`${spaSelectClass} w-full`}
                  >
                    {SPA_ROOM_TYPES.map((roomType) => (
                      <option key={roomType} value={roomType}>
                        {SPA_ROOM_TYPE_LABELS[roomType]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={roomForm.capacity}
                    onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })}
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Turnaround (m)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={roomForm.turnaroundMinutes}
                    onChange={(e) => setRoomForm({ ...roomForm, turnaroundMinutes: Number(e.target.value) })}
                    className={spaInputClass}
                  />
                </div>
              </div>
              <button type="submit" disabled={saving || !locationId} className={`${spaPrimaryBtnClass} w-full`}>
                Add Room
              </button>
            </form>
          </SpaSectionCard>

          <SpaSectionCard
            title="Add Station / Salon Resource"
            subtitle="Hair chairs, barber chairs, nail stations, lash beds & makeup desks"
            icon={Plus}
          >
            <form onSubmit={handleCreateResource} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Resource Name</label>
                  <input
                    required
                    value={resourceForm.name}
                    onChange={(e) => setResourceForm({ ...resourceForm, name: e.target.value })}
                    placeholder="Hair Chair 1"
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Code</label>
                  <input
                    required
                    value={resourceForm.code}
                    onChange={(e) => setResourceForm({ ...resourceForm, code: e.target.value })}
                    placeholder="HC-01"
                    className={`${spaInputClass} font-mono uppercase`}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Kind</label>
                  <select
                    value={resourceForm.kind}
                    onChange={(e) => setResourceForm({ ...resourceForm, kind: e.target.value as SpaResourceKind })}
                    className={`${spaSelectClass} w-full`}
                  >
                    {SPA_RESOURCE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {SPA_RESOURCE_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={resourceForm.capacity}
                    onChange={(e) => setResourceForm({ ...resourceForm, capacity: Number(e.target.value) })}
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Turnaround (m)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={resourceForm.turnaroundMinutes}
                    onChange={(e) => setResourceForm({ ...resourceForm, turnaroundMinutes: Number(e.target.value) })}
                    className={spaInputClass}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={saving || !locationId}
                className="w-full rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/15 px-4 py-2.5 text-xs font-semibold text-[#f0c0ca] transition hover:bg-[#d894a3]/25 disabled:opacity-50 sm:text-sm"
              >
                Add Resource
              </button>
            </form>
          </SpaSectionCard>

          <SpaSectionCard title="Add Portable Equipment" subtitle="Shared warmers, steamers, and add-on devices" icon={Wrench}>
            <form onSubmit={handleCreateEquipment} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] text-slate-400">Equipment Name</label>
                  <input
                    required
                    value={eqForm.name}
                    onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })}
                    placeholder="Hot Stone Warmer"
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={eqForm.quantity}
                    onChange={(e) => setEqForm({ ...eqForm, quantity: Number(e.target.value) })}
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Add-On Fee (₦)</label>
                  <input
                    type="number"
                    min={0}
                    value={eqForm.extraFee}
                    onChange={(e) => setEqForm({ ...eqForm, extraFee: Number(e.target.value) })}
                    placeholder="0"
                    className={spaInputClass}
                  />
                </div>
              </div>
              <button type="submit" disabled={saving || !locationId} className={`${spaSecondaryBtnClass} w-full`}>
                Save Equipment
              </button>
            </form>
          </SpaSectionCard>
        </div>

        <div className="space-y-6">
          <SpaSectionCard title={`Treatment Rooms (${rooms.length})`} subtitle="Update live room availability status" icon={DoorOpen}>
            {loading ? (
              <p className="py-8 text-center text-xs text-slate-400">Loading rooms…</p>
            ) : rooms.length === 0 ? (
              <SpaEmptyState icon={DoorOpen} title="No treatment rooms yet" description="Add your first suite using the form." compact />
            ) : (
              <div className="space-y-2.5">
                {rooms.map((rm) => (
                  <div
                    key={rm.id}
                    className="flex flex-col gap-3 rounded-xl border border-white/[0.06] bg-[#08111e] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">{rm.name}</span>
                        <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                          {rm.code}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {rm.roomType.replace(/_/g, ' ')} · Capacity {rm.capacity} · {rm.turnaroundMinutes}m turnaround
                      </p>
                    </div>
                    <select
                      value={rm.status}
                      onChange={(e) => updateRoomStatus(rm.id, e.target.value)}
                      className={`${spaSelectClass} text-xs font-semibold`}
                    >
                      {ROOM_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title={`Stations & Salon Resources (${resources.length})`} subtitle="Shared booking stations">
            {resources.length === 0 ? (
              <SpaEmptyState icon={Sparkles} title="No salon stations yet" compact />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {resources.map((resItem) => (
                  <div
                    key={resItem.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">{resItem.name}</p>
                      <p className="mt-0.5 text-slate-400">
                        {SPA_RESOURCE_KIND_LABELS[resItem.kind as SpaResourceKind] || resItem.kind} ·{' '}
                        <span className="font-mono">{resItem.code}</span> · {resItem.status}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                      {resItem.legacyRoomId ? 'ROOM-LINKED' : 'RESOURCE'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title={`Equipment (${equipment.length})`} subtitle="Tracked portable tools" icon={Wrench}>
            {equipment.length === 0 ? (
              <SpaEmptyState icon={Wrench} title="No portable equipment tracked yet" compact />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {equipment.map((eq) => (
                  <div
                    key={eq.id}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold text-white">{eq.name}</p>
                      <p className="mt-0.5 text-slate-400">
                        Qty: {eq.quantity} · Status: {eq.status}
                      </p>
                    </div>
                    {Number(eq.extraFee ?? 0) > 0 && (
                      <span className="shrink-0 rounded-md border border-[#d4a853]/30 bg-[#d4a853]/15 px-2 py-0.5 font-semibold text-[#e5c177] tabular-nums">
                        +₦{Number(eq.extraFee).toLocaleString()}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        </div>
      </div>
    </div>
  );
}
