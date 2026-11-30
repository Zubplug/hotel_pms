'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useMemo, useState } from 'react';
import type { ElementType, SVGProps } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity, BedDouble, Building2, CheckCircle2, ChevronRight, CircleAlert,
  Filter, LayoutGrid, List, Plus, Power, RefreshCw, Search, ShieldAlert,
  Sparkles, Wrench,
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { StatusTransitionDialog } from '@/components/rooms/StatusTransitionDialog';
import { RoomForm } from '@/components/rooms/RoomForm';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatRoomNumber } from '@/lib/format-room';
import { toast } from 'sonner';

type Room = {
  id: string; number: string; code: string; status: string; isActive: boolean;
  maintenanceStatus: string | null; roomType: { name: string; code: string } | null;
  building: { name: string } | null; floor: { number: number; name?: string | null } | null;
  reservationRooms?: Array<{ status: string; roomId?: string | null; reservation: { id: string; status: string; corporateAccountId?: string | null; primaryGuest?: { firstName?: string; lastName?: string } | null; folios?: Array<{ balance: string | number; currency?: string }> } }>;
};

const colors = ['#34d399', '#60a5fa', '#fbbf24', '#a78bfa', '#fb7185', '#f97316'];
const money = (value: unknown) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Number(value || 0));
const statusLabel = (status: string) => status.replaceAll('_', ' ');
const statusTone: Record<string, string> = { AVAILABLE: 'border-emerald-300/20 bg-emerald-300/10 text-emerald-200', OCCUPIED: 'border-sky-300/20 bg-sky-300/10 text-sky-200', DIRTY: 'border-amber-300/20 bg-amber-300/10 text-amber-200', CLEANING: 'border-violet-300/20 bg-violet-300/10 text-violet-200', OUT_OF_ORDER: 'border-rose-300/20 bg-rose-300/10 text-rose-200', MAINTENANCE: 'border-orange-300/20 bg-orange-300/10 text-orange-200' };

function Metric({ label, value, detail, icon: Icon, tone }: { label: string; value: number | string; detail: string; icon: ElementType; tone: string }) {
  return <Card className="border-white/[0.08] bg-white/[0.045] text-slate-100 shadow-2xl shadow-black/10"><CardContent className="flex items-start justify-between gap-3 p-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div><div className={`rounded-xl p-2.5 ${tone}`}><Icon className="h-5 w-5" /></div></CardContent></Card>;
}

function LoadingRooms() {
  return <div className="min-h-[70vh] space-y-6 rounded-3xl bg-[#07111f] p-6 text-slate-200"><div className="h-10 w-80 animate-pulse rounded bg-white/[0.07]" /><div className="grid gap-4 md:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl bg-white/[0.06]" />)}</div><div className="h-96 animate-pulse rounded-2xl bg-white/[0.06]" /></div>;
}

export default function RoomsPage() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [building, setBuilding] = useState('ALL');
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [roomEditorOpen, setRoomEditorOpen] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const enabled = !propertyLoading && !!propertyId;
  const { data: response, isLoading, isError, refetch } = useQuery({
    queryKey: ['rooms', 'command-center', propertyId],
    queryFn: async () => {
      const res = await fetch(`/api/v1/rooms?propertyId=${encodeURIComponent(propertyId)}&page=1&pageSize=100`, { cache: 'no-store' });
      const raw = await res.text();
      let body: any = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { /* report a useful error below */ }
      if (!res.ok) throw new Error(body?.error?.message || body?.error || `Room inventory request failed (${res.status})`);
      if (!Array.isArray(body?.data)) throw new Error('Room inventory returned an invalid response');
      return body;
    },
    enabled,
  });
  const { data: editingRoom, isLoading: editingRoomLoading } = useQuery({
    queryKey: ['room', editingRoomId],
    queryFn: async () => { const res = await fetch(`/api/v1/rooms/${editingRoomId}`); if (!res.ok) throw new Error('Failed to load room'); return (await res.json()).data; },
    enabled: roomEditorOpen && !!editingRoomId,
  });
  const rooms: Room[] = useMemo(() => Array.isArray(response?.data) ? response.data : [], [response]);
  const buildings = useMemo(() => Array.from(new Set(rooms.map((room) => room.building?.name).filter(Boolean))) as string[], [rooms]);
  const filteredRooms = useMemo(() => { const query = search.trim().toLowerCase(); return rooms.filter((room) => { const matchesSearch = !query || [room.number, room.code, room.roomType?.name, room.building?.name].filter(Boolean).join(' ').toLowerCase().includes(query); return matchesSearch && (status === 'ALL' || room.status === status) && (building === 'ALL' || room.building?.name === building); }); }, [rooms, search, status, building]);
  const counts = useMemo(() => ({ total: rooms.length, active: rooms.filter((room) => room.isActive).length, available: rooms.filter((room) => room.status === 'AVAILABLE').length, occupied: rooms.filter((room) => room.status === 'OCCUPIED').length, attention: rooms.filter((room) => ['DIRTY', 'CLEANING', 'OUT_OF_ORDER', 'MAINTENANCE'].includes(room.status) || (room.maintenanceStatus && room.maintenanceStatus !== 'NONE')).length, outOfOrder: rooms.filter((room) => room.status === 'OUT_OF_ORDER').length }), [rooms]);
  const statusData = useMemo(() => Object.entries(rooms.reduce((result: Record<string, number>, room) => { result[room.status] = (result[room.status] || 0) + 1; return result; }, {})).map(([name, value]) => ({ name: statusLabel(name), value })), [rooms]);
  const buildingData = useMemo(() => buildings.map((name) => ({ name, rooms: rooms.filter((room) => room.building?.name === name).length, ready: rooms.filter((room) => room.building?.name === name && room.status === 'AVAILABLE').length })), [buildings, rooms]);
  const readiness = counts.total ? Math.round((counts.available / counts.total) * 100) : 0;
  const activeReservation = (room: Room): any => room.reservationRooms?.find((assignment) =>
    assignment.status === 'ACTIVE' &&
    assignment.roomId === room.id &&
    assignment.reservation.status === 'CHECKED_IN'
  )?.reservation;
  const roomDebt = (room: Room) => Number(activeReservation(room)?.folios?.reduce((total: number, folio: { balance?: string | number }) => total + Number(folio.balance || 0), 0) || 0);
  const openCreateRoom = () => { setEditingRoomId(null); setRoomEditorOpen(true); };
  const openEditRoom = (roomId: string) => { setEditingRoomId(roomId); setRoomEditorOpen(true); };
  const closeRoomEditor = () => { setRoomEditorOpen(false); setEditingRoomId(null); };

  const toggleRoom = async (room: Room) => { setBusyRoomId(room.id); try { const response = await fetch(`/api/v1/rooms/${room.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isActive: !room.isActive }) }); if (!response.ok) throw new Error('Unable to update room'); toast.success(room.isActive ? 'Room deactivated' : 'Room activated'); await refetch(); } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to update room'); } finally { setBusyRoomId(null); } };

  if (propertyLoading || (enabled && isLoading)) return <LoadingRooms />;
  if (!propertyId) return <div className="flex min-h-[50vh] items-center justify-center rounded-3xl bg-[#07111f] p-6 text-center text-sm text-slate-400">No property is selected. Refresh the page and select a property before opening room inventory.</div>;
  return <div className="min-h-screen space-y-6 rounded-3xl bg-[#07111f] p-4 text-slate-100 sm:p-6">
    <section className="relative overflow-hidden rounded-3xl border border-emerald-300/15 bg-gradient-to-br from-[#112b35] via-[#0b1d2c] to-[#091522] p-6 shadow-2xl shadow-black/20 sm:p-8"><div className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border-[40px] border-emerald-300/[0.06]" /><div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-end"><div><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />Live room operations</div><h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Rooms & inventory</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">Control availability, room readiness, housekeeping exceptions, and physical inventory for the assigned property.</p></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => void refetch()} className="border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/10"><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button><Button type="button" size="sm" onClick={openCreateRoom} className="bg-emerald-300 text-slate-950 hover:bg-emerald-200"><Plus className="mr-2 h-4 w-4" />Add room</Button></div></div></section>
    {isError ? <Card className="border-rose-300/20 bg-rose-300/[0.06] text-slate-100"><CardContent className="flex flex-col items-center gap-3 py-16 text-center"><ShieldAlert className="h-8 w-8 text-rose-300" /><p className="font-semibold">Room inventory could not be loaded</p><Button variant="outline" onClick={() => void refetch()} className="border-white/10 bg-transparent text-slate-200">Try again</Button></CardContent></Card> : <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"><Metric label="Physical rooms" value={counts.total} detail={`${counts.active} active inventory`} icon={BedDouble} tone="bg-sky-300/10 text-sky-300" /><Metric label="Ready to sell" value={counts.available} detail={`${readiness}% available now`} icon={CheckCircle2} tone="bg-emerald-300/10 text-emerald-300" /><Metric label="In house" value={counts.occupied} detail="Currently occupied" icon={KeyRoundIcon} tone="bg-violet-300/10 text-violet-300" /><Metric label="Attention queue" value={counts.attention} detail="Cleaning or maintenance" icon={CircleAlert} tone="bg-amber-300/10 text-amber-300" /><Metric label="Out of order" value={counts.outOfOrder} detail="Removed from sellable stock" icon={Wrench} tone="bg-rose-300/10 text-rose-300" /></div>
      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]"><Card className="border-white/[0.08] bg-white/[0.045] text-slate-100"><CardHeader><CardTitle>Room status control</CardTitle><CardDescription className="text-slate-400">Current front-office and housekeeping distribution from the live room ledger.</CardDescription></CardHeader><CardContent><div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={statusData} margin={{ top: 8, right: 8, left: -20, bottom: 8 }}><CartesianGrid vertical={false} stroke="rgba(148,163,184,.12)" /><XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: '#0d1b2a', border: '1px solid rgba(148,163,184,.2)', borderRadius: 12, color: '#e2e8f0' }} /><Bar dataKey="value" name="Rooms" radius={[6, 6, 0, 0]} fill="#34d399" /></BarChart></ResponsiveContainer></div></CardContent></Card><Card className="border-white/[0.08] bg-white/[0.045] text-slate-100"><CardHeader><CardTitle>Inventory readiness</CardTitle><CardDescription className="text-slate-400">Available, occupied, and exception mix.</CardDescription></CardHeader><CardContent><div className="h-56"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={58} outerRadius={82} paddingAngle={3}>{statusData.map((entry, index) => <Cell key={entry.name} fill={colors[index % colors.length]} />)}</Pie><Tooltip contentStyle={{ background: '#0d1b2a', border: '1px solid rgba(148,163,184,.2)', borderRadius: 12, color: '#e2e8f0' }} /></PieChart></ResponsiveContainer></div><p className="text-center text-3xl font-semibold text-white">{readiness}%</p><p className="text-center text-xs text-slate-500">ready for assignment</p></CardContent></Card></div>
      <Card className="border-white/[0.08] bg-white/[0.045] text-slate-100"><CardHeader><CardTitle>Building readiness</CardTitle><CardDescription className="text-slate-400">Compare total inventory with rooms ready for assignment by building.</CardDescription></CardHeader><CardContent><div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={buildingData} margin={{ top: 8, right: 8, left: -20, bottom: 8 }}><CartesianGrid vertical={false} stroke="rgba(148,163,184,.12)" /><XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: '#0d1b2a', border: '1px solid rgba(148,163,184,.2)', borderRadius: 12, color: '#e2e8f0' }} /><Bar dataKey="rooms" name="Total rooms" fill="#475569" radius={[5, 5, 0, 0]} /><Bar dataKey="ready" name="Ready" fill="#34d399" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></CardContent></Card>
      <Card className="border-white/[0.08] bg-white/[0.045] text-slate-100"><CardContent className="p-4"><div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div className="flex flex-1 flex-col gap-3 sm:flex-row"><div className="relative w-full max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search room, type, building…" className="h-10 border-white/10 bg-slate-950 pl-9 text-slate-100 placeholder:text-slate-600" /></div><Select value={status} onValueChange={(value) => value && setStatus(value)}><SelectTrigger className="w-full border-white/10 bg-slate-950 text-slate-200 sm:w-[180px]"><Filter className="mr-2 h-4 w-4 text-slate-500" /><SelectValue /></SelectTrigger><SelectContent className="border-white/10 bg-[#0d1b2a] text-slate-200">{['ALL', 'AVAILABLE', 'OCCUPIED', 'DIRTY', 'CLEANING', 'OUT_OF_ORDER', 'MAINTENANCE'].map((item) => <SelectItem key={item} value={item}>{item === 'ALL' ? 'All statuses' : statusLabel(item)}</SelectItem>)}</SelectContent></Select><Select value={building} onValueChange={(value) => value && setBuilding(value)}><SelectTrigger className="w-full border-white/10 bg-slate-950 text-slate-200 sm:w-[180px]"><Building2 className="mr-2 h-4 w-4 text-slate-500" /><SelectValue placeholder="All buildings" /></SelectTrigger><SelectContent className="border-white/10 bg-[#0d1b2a] text-slate-200"><SelectItem value="ALL">All buildings</SelectItem>{buildings.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div><div className="flex items-center justify-between gap-3"><p className="text-sm text-slate-500"><span className="font-semibold text-slate-200">{filteredRooms.length}</span> of {rooms.length} rooms</p><div className="flex items-center rounded-lg border border-white/10 bg-slate-950 p-1"><Button variant={view === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-8 text-slate-300" onClick={() => setView('grid')}><LayoutGrid className="h-4 w-4" /></Button><Button variant={view === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-8 text-slate-300" onClick={() => setView('list')}><List className="h-4 w-4" /></Button></div></div></div></CardContent></Card>
      <RoomInventory
        rooms={filteredRooms}
        totalRooms={rooms.length}
        view={view}
        activeReservation={activeReservation}
        roomDebt={roomDebt}
        onSelect={setSelectedRoom}
        onEdit={openEditRoom}
        onToggle={(room) => void toggleRoom(room)}
        busyRoomId={busyRoomId}
      />
    </>}
    {selectedRoom && <StatusTransitionDialog isOpen={!!selectedRoom} onClose={() => setSelectedRoom(null)} roomId={selectedRoom.id} currentStatus={selectedRoom.status} onSuccess={() => void refetch()} />}
    <Dialog open={roomEditorOpen} onOpenChange={(open) => !open && closeRoomEditor()}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-white/10 bg-[#0d1b2a] text-slate-100 sm:max-w-3xl">
        <DialogHeader><DialogTitle className="text-xl text-white">{editingRoomId ? 'Edit room' : 'Add room'}</DialogTitle><DialogDescription className="text-slate-400">Maintain room identity, placement, type, and operating capacity for this property.</DialogDescription></DialogHeader>
        {editingRoomId && editingRoomLoading ? <div className="flex items-center justify-center py-16 text-sm text-slate-400">Loading room details…</div> : <RoomForm key={editingRoomId || 'new'} initialData={editingRoomId ? editingRoom : undefined} darkTheme onSaved={() => { closeRoomEditor(); void refetch(); }} onCancel={closeRoomEditor} />}
      </DialogContent>
    </Dialog>
  </div>;
}

function RoomInventory({
  rooms,
  totalRooms,
  view,
  activeReservation,
  roomDebt,
  onSelect,
  onEdit,
  onToggle,
  busyRoomId,
}: {
  rooms: Room[];
  totalRooms: number;
  view: 'grid' | 'list';
  activeReservation: (room: Room) => any;
  roomDebt: (room: Room) => number;
  onSelect: (room: Room) => void;
  onEdit: (roomId: string) => void;
  onToggle: (room: Room) => void;
  busyRoomId: string | null;
}) {
  if (rooms.length === 0) {
    return <Card className="border-white/[0.08] bg-white/[0.045] text-slate-100"><CardContent className="flex min-h-40 flex-col items-center justify-center gap-2 p-8 text-center"><BedDouble className="h-8 w-8 text-slate-600" /><p className="font-semibold text-slate-300">No rooms match this view</p><p className="text-sm text-slate-500">Clear the search or filters to see the full room inventory.</p></CardContent></Card>;
  }

  return <div className={view === 'grid' ? 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3' : 'space-y-3'}>
    {rooms.map((room) => {
      const reservation = activeReservation(room);
      const outstanding = roomDebt(room);
      const guestName = `${reservation?.primaryGuest?.firstName || ''} ${reservation?.primaryGuest?.lastName || ''}`.trim();
      return <Card key={room.id} className="cursor-pointer border-white/[0.08] bg-white/[0.045] text-slate-100 transition hover:border-emerald-300/30 hover:bg-white/[0.07]" onClick={() => onSelect(room)}>
        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-3"><div><p className="text-lg font-semibold text-white">Room {formatRoomNumber(room.number)}</p><p className="mt-1 text-xs text-slate-500">{room.roomType?.name || 'Room type not set'}{room.building?.name ? ` · ${room.building.name}` : ''}</p></div><Badge className={statusTone[room.status] || 'border-white/10 bg-white/5 text-slate-300'} variant="outline">{statusLabel(room.status)}</Badge></div>
          <div className="mt-4 grid gap-2 text-xs text-slate-400 sm:grid-cols-2"><span>Code: <strong className="text-slate-200">{room.code || room.roomType?.code || '—'}</strong></span><span>Floor: <strong className="text-slate-200">{room.floor?.name || room.floor?.number || '—'}</strong></span>{reservation && <span className="truncate sm:col-span-2">Guest: <strong className="text-slate-200">{guestName || 'Checked-in guest'}</strong></span>}{outstanding > 0 && <span className="text-amber-300 sm:col-span-2">Outstanding folio: {money(outstanding)}</span>}</div>
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3" onClick={(event) => event.stopPropagation()}><Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-slate-300 hover:bg-white/10 hover:text-white" onClick={() => onEdit(room.id)}><ChevronRight className="h-3.5 w-3.5" />Edit</Button><Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-slate-400 hover:bg-white/10 hover:text-white" disabled={busyRoomId === room.id} onClick={() => onToggle(room)}><Power className="h-3.5 w-3.5" />{room.isActive ? 'Deactivate' : 'Activate'}</Button></div>
        </CardContent>
      </Card>;
    })}
    <p className="sr-only">Showing {rooms.length} of {totalRooms} rooms.</p>
  </div>;
}

function KeyRoundIcon(props: SVGProps<SVGSVGElement>) {
  return <Activity {...props} />;
}
