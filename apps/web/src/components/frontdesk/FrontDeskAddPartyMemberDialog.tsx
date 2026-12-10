'use client';

import { useEffect, useState } from 'react';
import { Loader2, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SearchableSelect } from '@/components/ui/searchable-select';

const unwrap = (value: any) => value?.data ?? value ?? [];

export function FrontDeskAddPartyMemberDialog({ partyId, propertyId, open, onClose, onSuccess }: { partyId: string; propertyId: string; open: boolean; onClose: () => void; onSuccess: () => void }) {
  const { provider } = useLodgeCoreProvider();
  const [guestQuery, setGuestQuery] = useState('');
  const [guests, setGuests] = useState<any[]>([]);
  const [guestId, setGuestId] = useState('');
  const [guestLabel, setGuestLabel] = useState('');
  const [roomTypes, setRoomTypes] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [roomTypeId, setRoomTypeId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const start = new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    setCheckIn(start.toISOString().slice(0, 10));
    setCheckOut(end.toISOString().slice(0, 10));
    void provider.roomTypes.list(propertyId).then((result: any) => {
      setRoomTypes(unwrap(result).map((type: any) => ({
        ...type,
        id: String(type.id),
        name: String(type.name || type.label || type.code || type.id),
      })));
    });
  }, [open, propertyId, provider]);
  useEffect(() => { if (!guestQuery.trim() || guestQuery.trim().length < 2) { setGuests([]); return; } const timer = window.setTimeout(() => void provider.guests.search(guestQuery.trim()).then((result: any) => setGuests(unwrap(result).slice(0, 8))), 250); return () => window.clearTimeout(timer); }, [guestQuery, provider]);
  const loadRooms = async (typeId: string) => { setRoomTypeId(typeId); setRoomId(''); if (!typeId || !checkIn || !checkOut) return setRooms([]); const result = await provider.rooms.getAvailable(propertyId, typeId, `${checkIn}T00:00:00.000Z`, `${checkOut}T00:00:00.000Z`); setRooms(unwrap(result).map((room: any) => ({ ...room, id: String(room.id), number: String(room.number) }))); };
  const submit = async () => { if (!guestId || !roomTypeId || !roomId || !checkIn || !checkOut) return toast.error('Select the guest, dates, room type, and room.'); setSaving(true); try { const result = await provider.reservationParties.addMember(partyId, { guestId, roomTypeId, roomId, checkIn, checkOut }); if (!result?.success && result?.error) throw new Error(result.error?.message || result.error); toast.success('Guest added to the payer-led party'); onSuccess(); onClose(); } catch (error: any) { toast.error(error?.message || 'Unable to add guest'); } finally { setSaving(false); } };
  if (!open) return null;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-2xl rounded-3xl border border-white/10 bg-[#14161D] p-6 text-white shadow-2xl"><div className="mb-5 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#E5C17B]">Payer-led party</p><h2 className="mt-1 text-xl font-semibold">Add another guest</h2><p className="mt-1 text-xs text-slate-400">Creates a separate reservation and links its billing to the lead payer.</p></div><button onClick={onClose} className="rounded-xl p-2 text-slate-400 hover:bg-white/10" aria-label="Close"><X className="h-5 w-5" /></button></div><div className="grid gap-4 md:grid-cols-2"><div className="relative md:col-span-2"><label className="text-xs font-semibold text-slate-300">Guest</label><div className="relative mt-1.5"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" /><input value={guestLabel || guestQuery} onChange={(event) => { setGuestLabel(''); setGuestId(''); setGuestQuery(event.target.value); }} placeholder="Search name, phone, or email" className="w-full rounded-xl border border-white/10 bg-[#09090B] py-2.5 pl-10 pr-3 text-sm" /></div>{guests.length > 0 && <div className="absolute z-10 mt-1 w-[calc(100%-3rem)] overflow-hidden rounded-xl border border-white/10 bg-[#20222A]">{guests.map((guest) => <button key={guest.id} onClick={() => { setGuestId(guest.id); setGuestLabel(`${guest.firstName} ${guest.lastName}`); setGuestQuery(''); setGuests([]); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-white/10">{guest.firstName} {guest.lastName}<span className="ml-2 text-xs text-slate-500">{guest.phone || guest.email || ''}</span></button>)}</div>}</div><label className="text-xs font-semibold text-slate-300">Check-in<input type="date" value={checkIn} onChange={(event) => { setCheckIn(event.target.value); setRoomId(''); }} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm" /></label><label className="text-xs font-semibold text-slate-300">Check-out<input type="date" value={checkOut} onChange={(event) => { setCheckOut(event.target.value); setRoomId(''); }} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm" /></label><label className="text-xs font-semibold text-slate-300">Room type<SearchableSelect value={roomTypeId} onChange={(value) => void loadRooms(value)} options={roomTypes.map((type) => ({ value: type.id, label: type.name }))} placeholder="Select room type" searchPlaceholder="Search room types…" emptyMessage="No room types available" dark className="mt-1.5" /></label><label className="text-xs font-semibold text-slate-300">Available room<SearchableSelect value={roomId} onChange={setRoomId} options={rooms.map((room) => ({ value: String(room.id), label: `Room ${room.number}` }))} placeholder="Select room" searchPlaceholder="Search rooms…" emptyMessage="No rooms available" disabled={!roomTypeId || !rooms.length} dark className="mt-1.5" /></label></div><div className="mt-6 flex justify-end gap-3"><button onClick={onClose} className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-slate-300">Cancel</button><button onClick={() => void submit()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-[#E5C17B] px-4 py-2.5 text-sm font-bold text-[#09090B] disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add guest</button></div></div></div>;
}
