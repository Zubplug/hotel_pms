'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { DoorOpen, Plus, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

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

const ROOM_STATUSES = ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE'] as const;

export default function SpaRoomsPage() {
  const { provider } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState('');
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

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

  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="text-2xl font-bold text-white">Treatment Rooms &amp; Equipment</h1>
        <p className="text-sm text-slate-400 mt-1">
          Manage room capacity, turnaround preparation times, maintenance status, and shared spa equipment.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.45fr]">
        <div className="space-y-6">
          <form
            onSubmit={handleCreateRoom}
            className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Plus className="h-4 w-4 text-cyan-300" />
              Add Treatment Room
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Room Name</label>
                <input
                  required
                  value={roomForm.name}
                  onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                  placeholder="Serenity Suite 1"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Code</label>
                <input
                  required
                  value={roomForm.code}
                  onChange={(e) => setRoomForm({ ...roomForm, code: e.target.value })}
                  placeholder="RM-01"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm font-mono text-white uppercase"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Type</label>
                <select
                  value={roomForm.roomType}
                  onChange={(e) => setRoomForm({ ...roomForm, roomType: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                >
                  <option value="SINGLE">Single</option>
                  <option value="COUPLES">Couples</option>
                  <option value="SUITE">VIP Suite</option>
                  <option value="STEAM_SAUNA">Steam / Sauna</option>
                  <option value="HYDRO">Hydrotherapy</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Capacity</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={roomForm.capacity}
                  onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Turnaround (m)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={roomForm.turnaroundMinutes}
                  onChange={(e) => setRoomForm({ ...roomForm, turnaroundMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving || !locationId}
              className="w-full rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
            >
              Add Room
            </button>
          </form>

          <form
            onSubmit={handleCreateEquipment}
            className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Wrench className="h-4 w-4 text-amber-300" />
              Add Portable Equipment
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">Equipment Name</label>
                <input
                  required
                  value={eqForm.name}
                  onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })}
                  placeholder="Hot Stone Warmer"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Qty</label>
                <input
                  type="number"
                  min={1}
                  value={eqForm.quantity}
                  onChange={(e) => setEqForm({ ...eqForm, quantity: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Add-On Fee (₦)</label>
                <input
                  type="number"
                  min={0}
                  value={eqForm.extraFee}
                  onChange={(e) => setEqForm({ ...eqForm, extraFee: Number(e.target.value) })}
                  placeholder="0"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving || !locationId}
              className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
            >
              Save Equipment
            </button>
          </form>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5">
            <h2 className="text-base font-semibold text-white flex items-center gap-2 mb-4">
              <DoorOpen className="h-4 w-4 text-cyan-300" />
              Treatment Rooms ({rooms.length})
            </h2>
            {loading ? (
              <p className="text-sm text-slate-400 py-6 text-center">Loading rooms…</p>
            ) : rooms.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">No treatment rooms added yet.</p>
            ) : (
              <div className="space-y-2.5">
                {rooms.map((rm) => (
                  <div
                    key={rm.id}
                    className="rounded-xl border border-white/[0.06] bg-[#08101c] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white text-sm">{rm.name}</span>
                        <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10px] font-mono text-slate-300">
                          {rm.code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {rm.roomType.replace(/_/g, ' ')} · Capacity {rm.capacity} · {rm.turnaroundMinutes}m turnaround
                      </p>
                    </div>
                    <select
                      value={rm.status}
                      onChange={(e) => updateRoomStatus(rm.id, e.target.value)}
                      className="rounded-lg border border-white/15 bg-[#0e192b] px-2.5 py-1.5 text-xs font-semibold text-white"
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
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5">
            <h2 className="text-base font-semibold text-white mb-3">Equipment ({equipment.length})</h2>
            {equipment.length === 0 ? (
              <p className="text-xs text-slate-400">No portable equipment tracked yet.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {equipment.map((eq) => (
                  <div key={eq.id} className="rounded-xl border border-white/[0.06] bg-[#08101c] p-3 text-xs flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-white">{eq.name}</p>
                      <p className="text-slate-400 mt-0.5">Qty: {eq.quantity} · Status: {eq.status}</p>
                    </div>
                    {Number(eq.extraFee ?? 0) > 0 && (
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200 shrink-0">
                        +₦{Number(eq.extraFee).toLocaleString()}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
