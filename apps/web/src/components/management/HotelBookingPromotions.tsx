'use client';

import { FormEvent, useState } from 'react';

type RoomType = { id: string; name: string };
type Promotion = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  discountBps: number;
  status: string;
  usedCount: number;
  maxUsesTotal: number | null;
  validFrom: string;
  validTo: string;
  minimumNights: number;
  maximumNights?: number | null;
  roomTypeIds: string[];
};

function toInputDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function HotelBookingPromotions({ propertyId, propertyName, roomTypes, initialPromotions }: { propertyId: string; propertyName: string; roomTypes: RoomType[]; initialPromotions: Promotion[] }) {
  const [promotions, setPromotions] = useState(initialPromotions);
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [editRooms, setEditRooms] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(null);
    const form = new FormData(event.currentTarget);
    const payload = { propertyId, code: form.get('code'), name: form.get('name'), discountPercent: form.get('discountPercent'), validFrom: form.get('validFrom'), validTo: form.get('validTo'), minimumNights: form.get('minimumNights'), maximumNights: form.get('maximumNights'), maxUsesTotal: form.get('maxUsesTotal'), roomTypeIds: selectedRooms };
    try {
      const response = await fetch('/api/v1/booking-promotions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error?.message || json.error || 'Unable to create promotion');
      setPromotions([json.data ?? json.promotion, ...promotions]); setSelectedRooms([]); event.currentTarget.reset(); setMessage('Draft saved. Publish it when the offer has been reviewed.');
    } catch (error: any) { setMessage(error.message); } finally { setBusy(false); }
  }

  function startEdit(item: Promotion) {
    setEditing(item); setEditRooms(item.roomTypeIds); setMessage(null);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editing) return;
    setBusy(true); setMessage(null);
    const form = new FormData(event.currentTarget);
    const payload = {
      propertyId, id: editing.id, action: 'edit', code: form.get('code'), name: form.get('name'), description: form.get('description'),
      discountPercent: form.get('discountPercent'), validFrom: form.get('validFrom'), validTo: form.get('validTo'),
      minimumNights: form.get('minimumNights'), maximumNights: form.get('maximumNights'), maxUsesTotal: form.get('maxUsesTotal'), roomTypeIds: editRooms,
    };
    try {
      const response = await fetch('/api/v1/booking-promotions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error?.message || json.error || 'Unable to update promotion');
      const updated = json.data ?? json.promotion;
      setPromotions(promotions.map(item => item.id === updated.id ? updated : item)); setEditing(null); setMessage('Promotion updated and recorded in the audit history.');
    } catch (error: any) { setMessage(error.message); } finally { setBusy(false); }
  }

  async function updateStatus(id: string, status: string) {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch('/api/v1/booking-promotions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ propertyId, id, status }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error?.message || json.error || 'Unable to update promotion');
      const updated = json.data ?? json.promotion; setPromotions(promotions.map(item => item.id === id ? updated : item));
    } catch (error: any) { setMessage(error.message); } finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <div className="rounded-2xl border border-emerald-300/20 bg-emerald-300/[.06] p-5"><p className="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-300">Standalone website promotions</p><h2 className="mt-2 text-xl font-semibold text-white">{propertyName}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">Create a percentage offer for this property’s standalone booking website. The code does not change walk-in rates, PMS reservations, POS prices, or any other property.</p></div>
    <section className="rounded-2xl border border-white/[.09] bg-[#0e1a2c] p-5"><h2 className="text-sm font-semibold text-white">Create promotion code</h2><p className="mt-1 text-xs text-slate-500">New offers start as drafts. Publishing is an explicit management action.</p><p className="mt-2 text-xs text-emerald-200/80">Start and end times use this property’s local timezone. LodgeCore stores them safely in UTC.</p><form onSubmit={create} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><label className="text-xs text-slate-400">Code<input name="code" required minLength={3} maxLength={40} placeholder="STANZEL10" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm uppercase text-white" /></label><label className="text-xs text-slate-400">Offer name<input name="name" required placeholder="Weekend offer" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Discount %<input name="discountPercent" required type="number" min="0.01" max="100" step="0.01" placeholder="10" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Maximum uses<input name="maxUsesTotal" type="number" min="1" placeholder="Unlimited" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Starts (property time)<input name="validFrom" required type="datetime-local" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Ends (property time)<input name="validTo" required type="datetime-local" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Minimum nights<input name="minimumNights" type="number" min="1" defaultValue="1" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Maximum discounted nights<input name="maximumNights" type="number" min="1" placeholder="Unlimited" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><div className="text-xs text-slate-400">Eligible rooms<div className="mt-2 flex flex-wrap gap-2">{roomTypes.map(room => <button type="button" key={room.id} onClick={() => setSelectedRooms(selectedRooms.includes(room.id) ? selectedRooms.filter(id => id !== room.id) : [...selectedRooms, room.id])} className={`rounded-lg border px-2.5 py-2 text-[11px] ${selectedRooms.includes(room.id) ? 'border-emerald-300/40 bg-emerald-300/15 text-emerald-200' : 'border-white/10 text-slate-400'}`}>{room.name}</button>)}</div></div><div className="sm:col-span-2 lg:col-span-4 flex items-center gap-3 border-t border-white/[.07] pt-4"><button disabled={busy} className="min-h-10 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-[#04120e] disabled:opacity-50">{busy ? 'Saving…' : 'Save draft promotion'}</button>{message && <span className="text-xs text-slate-400">{message}</span>}</div></form></section>
    {editing && <section className="rounded-2xl border border-emerald-300/30 bg-[#0e1a2c] p-5"><div className="flex items-start justify-between gap-4"><div><h2 className="text-sm font-semibold text-white">Edit {editing.code}</h2><p className="mt-1 text-xs text-slate-500">{editing.status === 'DRAFT' ? 'Draft fields are editable.' : 'Published pricing, code, property and start time are protected. Changes affect future holds only.'}</p></div><button type="button" onClick={() => setEditing(null)} className="text-xs text-slate-400">Cancel</button></div><form onSubmit={saveEdit} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><label className="text-xs text-slate-400">Code<input name="code" defaultValue={editing.code} disabled={editing.status !== 'DRAFT'} required className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm uppercase text-white disabled:cursor-not-allowed disabled:opacity-50" /></label><label className="text-xs text-slate-400">Offer name<input name="name" defaultValue={editing.name} required className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Discount %<input name="discountPercent" defaultValue={editing.discountBps / 100} disabled={editing.status !== 'DRAFT'} type="number" min="0.01" max="100" step="0.01" required className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white disabled:cursor-not-allowed disabled:opacity-50" /></label><label className="text-xs text-slate-400">Maximum uses<input name="maxUsesTotal" defaultValue={editing.maxUsesTotal ?? ''} type="number" min={editing.usedCount || 1} placeholder="Unlimited" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Starts (property time)<input name="validFrom" defaultValue={toInputDate(editing.validFrom)} disabled={editing.status !== 'DRAFT'} type="datetime-local" required className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white disabled:cursor-not-allowed disabled:opacity-50" /></label><label className="text-xs text-slate-400">Ends (property time)<input name="validTo" defaultValue={toInputDate(editing.validTo)} type="datetime-local" required className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Minimum nights<input name="minimumNights" defaultValue={editing.minimumNights} type="number" min="1" required className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400">Maximum nights<input name="maximumNights" defaultValue={editing.maximumNights ?? ''} type="number" min="1" placeholder="Unlimited" className="mt-2 min-h-10 w-full rounded-xl border border-white/10 bg-[#091323] px-3 text-sm text-white" /></label><label className="text-xs text-slate-400 sm:col-span-2 lg:col-span-4">Description<textarea name="description" defaultValue={editing.description ?? ''} maxLength={500} className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#091323] px-3 py-2 text-sm text-white" /></label><div className="sm:col-span-2 lg:col-span-4 text-xs text-slate-400">Eligible rooms<div className="mt-2 flex flex-wrap gap-2">{roomTypes.map(room => <button type="button" key={room.id} onClick={() => setEditRooms(editRooms.includes(room.id) ? editRooms.filter(id => id !== room.id) : [...editRooms, room.id])} className={`rounded-lg border px-2.5 py-2 text-[11px] ${editRooms.includes(room.id) ? 'border-emerald-300/40 bg-emerald-300/15 text-emerald-200' : 'border-white/10 text-slate-400'}`}>{room.name}</button>)}</div></div><div className="sm:col-span-2 lg:col-span-4"><button disabled={busy} className="min-h-10 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-[#04120e] disabled:opacity-50">{busy ? 'Saving…' : 'Save changes'}</button></div></form></section>}
    <section className="rounded-2xl border border-white/[.09] bg-[#0e1a2c] p-5"><h2 className="text-sm font-semibold text-white">Promotion catalogue</h2><div className="mt-4 divide-y divide-white/[.07]">{promotions.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No promotion codes created.</p> : promotions.map(item => <div key={item.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex items-center gap-3"><strong className="font-mono text-sm text-emerald-200">{item.code}</strong><span className="rounded-full border border-white/10 px-2 py-1 text-[10px] font-bold uppercase text-slate-400">{item.status}</span></div><p className="mt-1 text-xs text-slate-500">{item.name} · {item.discountBps / 100}% off · {item.usedCount}{item.maxUsesTotal ? `/${item.maxUsesTotal}` : ''} redemptions</p></div><div className="flex flex-wrap gap-2"><button onClick={() => startEdit(item)} disabled={busy} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50">Edit</button>{item.status === 'DRAFT' && <button onClick={() => updateStatus(item.id, 'ACTIVE')} disabled={busy} className="rounded-lg border border-emerald-300/20 px-3 py-2 text-xs font-semibold text-emerald-200">Publish</button>}{item.status === 'ACTIVE' && <><button onClick={() => updateStatus(item.id, 'PAUSED')} disabled={busy} className="rounded-lg border border-amber-300/20 px-3 py-2 text-xs font-semibold text-amber-200">Pause</button><button onClick={() => updateStatus(item.id, 'RETIRED')} disabled={busy} className="rounded-lg border border-red-300/20 px-3 py-2 text-xs font-semibold text-red-200">Retire</button></>}{item.status === 'PAUSED' && <button onClick={() => updateStatus(item.id, 'ACTIVE')} disabled={busy} className="rounded-lg border border-emerald-300/20 px-3 py-2 text-xs font-semibold text-emerald-200">Resume</button>}</div></div>)}</div></section>
  </div>;
}
