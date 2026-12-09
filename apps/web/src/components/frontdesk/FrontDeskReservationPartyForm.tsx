'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Loader2, Plus, Search, Trash2, Users, WalletCards } from 'lucide-react';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { isConcessionManagementPosition } from '@/lib/concession-accountability';

type Guest = { id: string; firstName: string; lastName: string; phone?: string | null; email?: string | null };
type RoomType = { id: string; name: string; baseRate?: number; currency?: string };
type GuestDetails = { firstName: string; lastName: string; email: string; phone: string; gender: string };
type PartyMember = {
  isNewGuest: boolean;
  guestId: string;
  guest?: Guest;
  guestDetails: GuestDetails;
  search: string;
  checkIn: string;
  checkOut: string;
  roomTypeId: string;
  roomId: string;
  roomNumber?: string;
  adults: number;
  children: number;
  adjustmentType: 'NONE' | 'DISCOUNT_PERCENTAGE' | 'DISCOUNT_FIXED';
  adjustmentValue: string;
  adjustmentReason: string;
  acknowledgedByStaffId: string;
};

const unwrap = (value: any) => value?.data ?? value ?? [];
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const emptyGuestDetails = (): GuestDetails => ({ firstName: '', lastName: '', email: '', phone: '', gender: '' });
const newPartyMember = (dates: { checkIn: string; checkOut: string }): PartyMember => ({
  isNewGuest: false,
  guestId: '',
  search: '',
  ...dates,
  roomTypeId: '',
  roomId: '',
  adults: 1,
  children: 0,
  adjustmentType: 'NONE',
  adjustmentValue: '',
  adjustmentReason: '',
  acknowledgedByStaffId: '',
  guestDetails: emptyGuestDetails(),
});

export function FrontDeskReservationPartyForm({ embedded = false, isWalkIn = false, prefillGuestId }: { embedded?: boolean; isWalkIn?: boolean; prefillGuestId?: string }) {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider, isOnline, isDesktopMode } = useLodgeCoreProvider();
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [members, setMembers] = useState<PartyMember[]>([]);
  const [suggestions, setSuggestions] = useState<Record<number, Guest[]>>({});
  const [availability, setAvailability] = useState<Record<number, any[]>>({});
  const [loadingRooms, setLoadingRooms] = useState<Record<number, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [activeStaff, setActiveStaff] = useState<any[]>([]);

  const defaultDates = useMemo(() => {
    const checkIn = new Date();
    const checkOut = new Date(checkIn);
    checkOut.setDate(checkOut.getDate() + 1);
    return { checkIn: dateKey(checkIn), checkOut: dateKey(checkOut) };
  }, []);

  useEffect(() => {
    setMembers([
      newPartyMember(defaultDates),
      newPartyMember(defaultDates),
    ]);
  }, [defaultDates]);

  useEffect(() => {
    if (!propertyId) return;
    void provider.roomTypes.list(propertyId).then((result: any) => setRoomTypes(unwrap(result)));
  }, [propertyId, provider]);

  useEffect(() => {
    if (!prefillGuestId) return;
    void provider.guests.search(prefillGuestId).then((result: any) => {
      const guests = unwrap(result);
      const list = Array.isArray(guests) ? guests : [];
      const guest = list.find((candidate: Guest) => candidate.id === prefillGuestId) || list[0];
      if (!guest) return;
      setMembers((current) => current.map((member, index) => index === 0
        ? { ...member, isNewGuest: false, guestId: guest.id, guest, search: '' }
        : member));
    });
  }, [prefillGuestId, provider]);

  useEffect(() => {
    if (!propertyId) return;
    void provider.auth.getActiveStaff(undefined, propertyId).then((result: any) => setActiveStaff(unwrap(result).filter((staff: any) => isConcessionManagementPosition(staff.position || staff.role))));
  }, [propertyId, provider]);

  const updateMember = (index: number, patch: Partial<PartyMember>) => {
    setMembers((current) => current.map((member, i) => i === index ? { ...member, ...patch } : member));
  };

  const searchGuests = async (index: number, query: string) => {
    updateMember(index, { search: query, guestId: '', guest: undefined });
    if (query.trim().length < 2) {
      setSuggestions((current) => ({ ...current, [index]: [] }));
      return;
    }
    try {
      const result = await provider.guests.search(query.trim());
      setSuggestions((current) => ({ ...current, [index]: unwrap(result).slice(0, 8) }));
    } catch {
      setSuggestions((current) => ({ ...current, [index]: [] }));
    }
  };

  const loadRooms = async (index: number, roomTypeId: string, checkIn: string, checkOut: string) => {
    updateMember(index, { roomTypeId, roomId: '', roomNumber: undefined });
    if (!propertyId || !roomTypeId || !checkIn || !checkOut || checkOut <= checkIn) return;
    setLoadingRooms((current) => ({ ...current, [index]: true }));
    try {
      const result = await provider.rooms.getAvailable(propertyId, roomTypeId, `${checkIn}T00:00:00.000Z`, `${checkOut}T00:00:00.000Z`);
      setAvailability((current) => ({ ...current, [index]: unwrap(result) }));
    } catch {
      setAvailability((current) => ({ ...current, [index]: [] }));
    } finally {
      setLoadingRooms((current) => ({ ...current, [index]: false }));
    }
  };

  const submit = async () => {
    if (!propertyId || (!isOnline && !isDesktopMode)) return toast.error('This booking can only be created from the LodgeCore desktop terminal or while online.');
    if (members.some((member) => ((!member.guestId && (!member.guestDetails.firstName || !member.guestDetails.lastName || member.guestDetails.phone.trim().length < 7)) || !member.roomTypeId || !member.roomId || !member.checkIn || !member.checkOut))) {
      return toast.error('Complete each guest profile, dates, room type, and room before saving.');
    }
    if (members.some((member) => member.adjustmentType !== 'NONE' && (!member.adjustmentValue || !member.adjustmentReason || !member.acknowledgedByStaffId))) {
      return toast.error('Every party discount needs a value, reason, and acknowledging manager.');
    }
    if (new Set(members.map((member) => member.guestId)).size !== members.length) {
      return toast.error('Each reservation must have a different guest profile.');
    }
    setSaving(true);
    try {
      const body = await provider.reservationParties.create({
        propertyId,
        source: isWalkIn ? 'WALK_IN' : 'RESERVATION',
        payerGuestId: members[0].guestId || undefined,
        members: members.map(({ guestId, isNewGuest, guestDetails, checkIn, checkOut, roomTypeId, roomId, adults, children, adjustmentType, adjustmentValue, adjustmentReason, acknowledgedByStaffId }) => ({
          guestId: isNewGuest ? undefined : guestId,
          guestDetails: isNewGuest ? guestDetails : undefined,
          checkIn, checkOut, roomTypeId, roomId, adults, children,
          adjustmentType: adjustmentType === 'NONE' ? undefined : adjustmentType,
          adjustmentValue: adjustmentValue ? Number(adjustmentValue) : undefined,
          adjustmentReason: adjustmentReason || undefined,
          acknowledgedByStaffId: acknowledgedByStaffId || undefined,
        })),
      });
      if (!body?.success) throw new Error(body?.error?.message || body?.error || 'Unable to create linked reservations');
      toast.success(`Linked payer booking ${body?.data?.party?.reference || ''} created`);
      router.push('/frontdesk/reservations');
    } catch (error: any) {
      toast.error(error?.message || 'Unable to create linked reservations');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={embedded ? 'text-[#F8F6F0]' : 'min-h-screen bg-[#09090B] px-4 py-8 text-[#F8F6F0] sm:px-6 lg:px-8'}>
      <div className={embedded ? 'mx-auto max-w-[1440px]' : 'mx-auto max-w-[1440px]'}>
        {!embedded && <button onClick={() => router.push('/frontdesk/reservations')} className="mb-6 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Reservations</button>}
        <div className="mb-8 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[.22em] text-[#E5C17B]">Front Desk · Linked payer booking</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Create a payer-led stay party</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Each guest receives a separate reservation, room, folio, and checkout. The lead payer’s folio receives the party’s stay and incidental charges.</p>
          </div>
          <div className="rounded-2xl border border-cyan-300/20 bg-cyan-300/10 px-4 py-3 text-xs text-cyan-100"><span className="font-bold">Offline-first booking</span><br />Saved atomically now; cloud sync follows automatically.</div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <section className="space-y-4">
            {members.map((member, index) => {
              const rooms = availability[index] || [];
              return <div key={index} className="rounded-3xl border border-white/10 bg-white/[.045] p-5 shadow-xl">
                <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
                  <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E5C17B]/15 text-[#E5C17B]"><Users className="h-4 w-4" /></span><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-500">Reservation {index + 1}</p><h2 className="font-semibold text-white">{index === 0 ? 'Lead payer' : `Party member ${index + 1}`}</h2></div></div>
                  {index > 1 && <button onClick={() => setMembers((current) => current.filter((_, i) => i !== index))} className="rounded-lg p-2 text-slate-500 hover:bg-rose-400/10 hover:text-rose-300" aria-label="Remove party member"><Trash2 className="h-4 w-4" /></button>}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="relative md:col-span-2">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-300">Guest profile {index === 0 && <span className="text-[#E5C17B]">· lead payer</span>}</label>
                      <div className="flex rounded-lg border border-white/10 bg-[#09090B] p-0.5 text-[11px] font-semibold">
                        <button type="button" onClick={() => updateMember(index, { isNewGuest: false, guestDetails: emptyGuestDetails() })} className={`rounded-md px-2.5 py-1.5 ${!member.isNewGuest ? 'bg-[#E5C17B] text-[#09090B]' : 'text-slate-400 hover:text-white'}`}>Existing guest</button>
                        <button type="button" onClick={() => updateMember(index, { isNewGuest: true, guestId: '', guest: undefined })} className={`rounded-md px-2.5 py-1.5 ${member.isNewGuest ? 'bg-[#E5C17B] text-[#09090B]' : 'text-slate-400 hover:text-white'}`}>New guest</button>
                      </div>
                    </div>
                    {!member.isNewGuest ? <>
                      <div className="relative"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" /><input value={member.guest ? `${member.guest.firstName} ${member.guest.lastName}` : member.search} onChange={(event) => void searchGuests(index, event.target.value)} placeholder="Search name, phone, or email" className="w-full rounded-xl border border-white/10 bg-[#09090B] py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#E5C17B]/60" /></div>
                      {(suggestions[index] || []).length > 0 && <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-white/10 bg-[#17181E] shadow-2xl">{suggestions[index].map((guest) => <button type="button" key={guest.id} onClick={() => { updateMember(index, { guestId: guest.id, guest, search: '' }); setSuggestions((current) => ({ ...current, [index]: [] })); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-white/10">{guest.firstName} {guest.lastName}<span className="ml-2 text-xs text-slate-500">{guest.phone || guest.email || ''}</span></button>)}</div>}
                    </> : <div className="grid gap-3 sm:grid-cols-2">
                      <input value={member.guestDetails.firstName} onChange={(event) => updateMember(index, { guestDetails: { ...member.guestDetails, firstName: event.target.value } })} placeholder="First name" className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" />
                      <input value={member.guestDetails.lastName} onChange={(event) => updateMember(index, { guestDetails: { ...member.guestDetails, lastName: event.target.value } })} placeholder="Last name" className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" />
                      <input value={member.guestDetails.phone} onChange={(event) => updateMember(index, { guestDetails: { ...member.guestDetails, phone: event.target.value } })} placeholder="Phone number (required)" className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" />
                      <input type="email" value={member.guestDetails.email} onChange={(event) => updateMember(index, { guestDetails: { ...member.guestDetails, email: event.target.value } })} placeholder="Email (optional)" className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" />
                    </div>}
                  </div>
                  <label className="text-xs font-semibold text-slate-300">Check-in<input type="date" value={member.checkIn} onChange={(event) => { const value = event.target.value; updateMember(index, { checkIn: value, roomId: '', roomNumber: undefined }); if (member.roomTypeId) void loadRooms(index, member.roomTypeId, value, member.checkOut); }} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" /></label>
                  <label className="text-xs font-semibold text-slate-300">Check-out<input type="date" value={member.checkOut} onChange={(event) => { const value = event.target.value; updateMember(index, { checkOut: value, roomId: '', roomNumber: undefined }); if (member.roomTypeId) void loadRooms(index, member.roomTypeId, member.checkIn, value); }} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" /></label>
                  <label className="text-xs font-semibold text-slate-300">Room type<select value={member.roomTypeId} onChange={(event) => void loadRooms(index, event.target.value, member.checkIn, member.checkOut)} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white"><option value="">Select room type</option>{roomTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
                  <label className="text-xs font-semibold text-slate-300">Assigned room<select value={member.roomId} onChange={(event) => updateMember(index, { roomId: event.target.value, roomNumber: rooms.find((room: any) => room.id === event.target.value)?.number })} disabled={!member.roomTypeId || loadingRooms[index]} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white disabled:opacity-50"><option value="">{loadingRooms[index] ? 'Checking availability…' : 'Select available room'}</option>{rooms.map((room: any) => <option key={room.id} value={room.id}>Room {room.number}</option>)}</select></label>
                </div>
                <div className="mt-5 rounded-2xl border border-amber-300/15 bg-amber-300/[.04] p-4">
                  <p className="mb-3 text-[10px] font-bold uppercase tracking-[.16em] text-amber-200">Optional room discount</p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <select value={member.adjustmentType} onChange={(event) => updateMember(index, { adjustmentType: event.target.value as PartyMember['adjustmentType'] })} className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white"><option value="NONE">No discount</option><option value="DISCOUNT_PERCENTAGE">Percentage</option><option value="DISCOUNT_FIXED">Fixed amount</option></select>
                    {member.adjustmentType !== 'NONE' && <input type="number" min="0" value={member.adjustmentValue} onChange={(event) => updateMember(index, { adjustmentValue: event.target.value })} placeholder={member.adjustmentType === 'DISCOUNT_PERCENTAGE' ? 'Percent' : 'Amount'} className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" />}
                    {member.adjustmentType !== 'NONE' && <select value={member.acknowledgedByStaffId} onChange={(event) => updateMember(index, { acknowledgedByStaffId: event.target.value })} className="rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white"><option value="">Acknowledging manager</option>{activeStaff.map((staff: any) => <option key={staff.id} value={staff.id}>{staff.firstName} {staff.lastName}</option>)}</select>}
                  </div>
                  {member.adjustmentType !== 'NONE' && <input value={member.adjustmentReason} onChange={(event) => updateMember(index, { adjustmentReason: event.target.value })} placeholder="Discount reason — approval is recorded per reservation" className="mt-3 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm text-white" />}
                </div>
              </div>;
            })}
            <button type="button" disabled={members.length >= 20} onClick={() => setMembers((current) => [...current, newPartyMember(defaultDates)])} className="inline-flex items-center gap-2 rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm font-semibold text-slate-300 hover:border-[#E5C17B]/50 hover:text-white disabled:opacity-40"><Plus className="h-4 w-4" /> Add another guest</button>
          </section>

          <aside className="h-fit rounded-3xl border border-[#E5C17B]/20 bg-[#E5C17B]/[.06] p-5 xl:sticky xl:top-6">
            <div className="mb-5 flex items-center gap-3"><WalletCards className="h-5 w-5 text-[#E5C17B]" /><h2 className="font-semibold text-white">Billing control</h2></div>
            <ul className="space-y-3 text-sm leading-5 text-slate-300"><li>• The first reservation is the lead payer.</li><li>• Every guest keeps an independent room and folio.</li><li>• Charges can be routed to the payer folio with the member reservation retained for audit.</li><li>• Members may check out individually.</li><li>• The party closes only after every reservation is checked out, cancelled, or marked no-show.</li></ul>
            <button onClick={() => void submit()} disabled={saving || (!isOnline && !isDesktopMode)} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 py-3 text-sm font-bold text-[#09090B] hover:bg-[#f0d18f] disabled:cursor-not-allowed disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{isOnline ? 'Create linked reservations' : 'Save offline and sync later'}</button>
          </aside>
        </div>
      </div>
    </div>
  );
}
