'use client';

import { useMemo, useState } from 'react';

type Ticket = {
  id: string;
  number: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  assignee: string | null;
  requesterEmail: string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
  organization: { id: string; name: string; slug: string } | null;
};

const openStatuses = new Set(['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER']);
const label = (value: unknown) => String(value || '—').replaceAll('_', ' ');

export function SupportTicketControlCenter({ initialTickets }: { initialTickets: Ticket[] }) {
  const [tickets, setTickets] = useState(initialTickets);
  const [filter, setFilter] = useState('OPEN');
  const [selectedId, setSelectedId] = useState(initialTickets[0]?.id || '');
  const [saving, setSaving] = useState(false);
  const selected = tickets.find((ticket) => ticket.id === selectedId) || tickets[0];
  const filtered = useMemo(() => tickets.filter((ticket) => filter === 'ALL' || (filter === 'OPEN' ? openStatuses.has(ticket.status) : ticket.status === filter)), [tickets, filter]);

  async function update(values: Record<string, string>) {
    if (!selected) return;
    setSaving(true);
    const response = await fetch('/api/hq/support', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: selected.id, ...values }) });
    const payload = await response.json().catch(() => null);
    setSaving(false);
    if (!response.ok || !payload?.ticket) return;
    setTickets((current) => current.map((ticket) => ticket.id === selected.id ? payload.ticket : ticket));
  }

  return <div className="min-h-full bg-[#07111f] p-5 text-slate-200 sm:p-8 xl:p-10"><div className="mx-auto max-w-[1500px] space-y-6">
    <header><p className="text-[10px] font-semibold uppercase tracking-[.22em] text-indigo-300">LodgeCore HQ · service operations</p><h1 className="mt-2 text-3xl font-semibold tracking-[-.04em] text-white">Technical support queue</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">Customer requests and automatically captured Front Desk/POS synchronization failures. Original operational events remain retryable and are not changed by ticket creation.</p></header>
    <div className="grid gap-3 sm:grid-cols-4">{[['Open', tickets.filter((ticket) => openStatuses.has(ticket.status)).length], ['Urgent', tickets.filter((ticket) => ['URGENT', 'HIGH'].includes(ticket.priority) && openStatuses.has(ticket.status)).length], ['Sync diagnostics', tickets.filter((ticket) => ticket.metadata?.source === 'OFFLINE_SYNC').length], ['Resolved', tickets.filter((ticket) => ['RESOLVED', 'CLOSED'].includes(ticket.status)).length]].map(([name, value]) => <div key={String(name)} className="rounded-2xl border border-white/10 bg-[#101b2f] p-4"><p className="text-[10px] uppercase tracking-[.14em] text-slate-500">{name}</p><p className="mt-2 text-2xl font-semibold text-white">{value}</p></div>)}</div>
    <section className="grid min-h-[560px] gap-5 xl:grid-cols-[.9fr_1.1fr]">
      <div className="rounded-2xl border border-white/10 bg-[#101b2f] p-4"><div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-semibold text-white">Ticket queue</h2><select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-lg border border-white/10 bg-[#07111f] px-2 py-2 text-xs text-slate-300"><option value="OPEN">Open</option><option value="ALL">All</option><option value="IN_PROGRESS">In progress</option><option value="WAITING_CUSTOMER">Waiting customer</option><option value="RESOLVED">Resolved</option><option value="CLOSED">Closed</option></select></div><div className="space-y-2">{filtered.map((ticket) => <button type="button" key={ticket.id} onClick={() => setSelectedId(ticket.id)} className={`w-full rounded-xl border p-3 text-left transition ${selected?.id === ticket.id ? 'border-indigo-300/40 bg-indigo-300/[.08]' : 'border-white/8 bg-white/[.025] hover:bg-white/[.06]'}`}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-[11px] font-semibold text-indigo-200">{ticket.number}</p><p className="mt-1 truncate text-sm font-medium text-white">{ticket.subject}</p><p className="mt-1 truncate text-xs text-slate-500">{ticket.organization?.name || 'Public website request'} · {new Date(ticket.createdAt).toLocaleString()}</p></div><span className="shrink-0 rounded-full bg-white/[.06] px-2 py-1 text-[10px] text-slate-300">{label(ticket.priority)}</span></div></button>)}{!filtered.length && <p className="py-12 text-center text-sm text-slate-500">No tickets in this queue.</p>}</div></div>
      {selected ? <div className="rounded-2xl border border-white/10 bg-[#101b2f] p-5"><div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-start"><div><p className="text-xs font-semibold text-indigo-200">{selected.number}</p><h2 className="mt-2 text-xl font-semibold text-white">{selected.subject}</h2><p className="mt-1 text-xs text-slate-500">{selected.organization?.name || 'Public website request'} · {selected.requesterEmail || 'System generated'}</p></div><div className="flex gap-2"><select disabled={saving} value={selected.status} onChange={(event) => void update({ status: event.target.value })} className="rounded-lg border border-white/10 bg-[#07111f] px-2 py-2 text-xs text-slate-300">{['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED'].map((status) => <option key={status}>{status}</option>)}</select><select disabled={saving} value={selected.priority} onChange={(event) => void update({ priority: event.target.value })} className="rounded-lg border border-white/10 bg-[#07111f] px-2 py-2 text-xs text-slate-300">{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((priority) => <option key={priority}>{priority}</option>)}</select></div></div><div className="mt-5 whitespace-pre-wrap rounded-xl border border-white/8 bg-[#07111f] p-4 text-sm leading-6 text-slate-300">{selected.description}</div><div className="mt-5 grid gap-3 sm:grid-cols-2">{Object.entries(selected.metadata || {}).filter(([key]) => !['rawPayload'].includes(key)).map(([key, value]) => <div key={key} className="rounded-xl border border-white/8 bg-white/[.025] p-3"><p className="text-[10px] uppercase tracking-[.14em] text-slate-500">{label(key)}</p><p className="mt-1 break-words text-xs text-slate-300">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</p></div>)}</div><label className="mt-5 block text-xs text-slate-500">Assignee<input disabled={saving} value={selected.assignee || ''} onChange={(event) => setTickets((current) => current.map((ticket) => ticket.id === selected.id ? { ...ticket, assignee: event.target.value } : ticket))} onBlur={(event) => void update({ assignee: event.target.value })} className="mt-2 w-full rounded-lg border border-white/10 bg-[#07111f] px-3 py-2 text-sm text-slate-200" placeholder="Assign an HQ owner" /></label></div> : <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-sm text-slate-500">Select a ticket to review.</div>}
    </section>
  </div></div>;
}
