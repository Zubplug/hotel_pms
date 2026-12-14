'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, CalendarPlus, Search, UserPlus, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

type CustomerRow = {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  email?: string | null;
  isVip?: boolean;
  vipLevel?: string | null;
  notes?: string | null;
  _count?: { spaAppointments?: number };
  spaLoyaltyAccounts?: Array<{ pointsBalance: number; tierName: string; lifetimePointsEarned: number }>;
};

type InHouseGuestRow = {
  reservationId: string;
  guestId: string;
  customerName: string;
  customerPhone?: string | null;
  roomNumber: string;
};

export default function SpaCustomersPage() {
  const { provider, isDesktopMode: isDesktop } = useLodgeCoreProvider();
  const [query, setQuery] = useState('');
  const [operatingMode, setOperatingMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>('STANDALONE');
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [inHouseGuests, setInHouseGuests] = useState<InHouseGuestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', email: '', notes: '' });

  const loadDirectory = useCallback(
    async (q: string) => {
      setLoading(true);
      const res = await provider.spa.searchCustomers(q);
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        setOperatingMode(res.data.operatingMode || 'STANDALONE');
        setCustomers(res.data.customers ?? []);
        setInHouseGuests(res.data.inHouseGuests ?? []);
      }
      setLoading(false);
    },
    [provider],
  );

  useEffect(() => {
    const handle = setTimeout(() => void loadDirectory(query), 180);
    return () => clearTimeout(handle);
  }, [query, loadDirectory]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!form.firstName.trim()) return;
    setSaving(true);
    const res = await provider.spa.registerCustomer({
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim() || 'Guest',
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      notes: form.notes.trim() || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Customer registered');
    setModalOpen(false);
    setForm({ firstName: '', lastName: '', phone: '', email: '', notes: '' });
    await loadDirectory(query);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-teal-400" />
            <h1 className="text-xl font-bold text-white">Spa Customer Directory</h1>
            {isDesktop && (
              <span className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-Ready
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Register walk-in &amp; returning Spa clients{operatingMode === 'HOTEL_INTEGRATED' ? ' alongside checked-in hotel guests' : ''}, and launch bookings in one click.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400"
        >
          <UserPlus className="h-4 w-4" />
          Register Customer
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, phone, email, or hotel room…"
          className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-10 pr-4 text-xs text-slate-100 placeholder:text-slate-500"
        />
      </div>

      {operatingMode === 'HOTEL_INTEGRATED' && inHouseGuests.length > 0 && (
        <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
            <Building2 className="h-4 w-4" /> Checked-In Hotel Guests ({inHouseGuests.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {inHouseGuests.map((g) => (
              <div
                key={g.reservationId}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/90 px-3.5 py-2.5"
              >
                <div>
                  <div className="text-xs font-semibold text-white">{g.customerName}</div>
                  <div className="text-[11px] text-indigo-300">Room {g.roomNumber}</div>
                </div>
                <Link
                  href={`/spa/calendar?customerType=HOTEL_GUEST&guestId=${encodeURIComponent(g.guestId)}&reservationId=${encodeURIComponent(g.reservationId)}&roomNumber=${encodeURIComponent(g.roomNumber)}&customerName=${encodeURIComponent(g.customerName)}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-500/20 px-2.5 py-1 text-[11px] font-semibold text-teal-300 hover:bg-teal-500/30"
                >
                  <CalendarPlus className="h-3.5 w-3.5" /> Book
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Spa Visits</th>
              <th className="px-4 py-3">Points Wallet</th>
              <th className="px-4 py-3 text-right">Book</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                  Loading directory…
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  No customers matched. Click &ldquo;Register Customer&rdquo; to add a walk-in profile.
                </td>
              </tr>
            ) : (
              customers.map((c) => {
                const fullName = `${c.firstName} ${c.lastName}`.trim();
                return (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-white">
                      {fullName}
                      {c.isVip && (
                        <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          VIP
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-slate-400">{c.email || '—'}</td>
                    <td className="px-4 py-3 text-slate-300">{c._count?.spaAppointments ?? 0}</td>
                    <td className="px-4 py-3">
                      {c.spaLoyaltyAccounts?.[0] ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                          {Number(c.spaLoyaltyAccounts[0].pointsBalance).toLocaleString()} pts • {c.spaLoyaltyAccounts[0].tierName}
                        </span>
                      ) : (
                        <span className="text-slate-500">0 pts</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/spa/calendar?customerType=EXTERNAL&guestId=${encodeURIComponent(c.id)}&customerName=${encodeURIComponent(fullName)}&customerPhone=${encodeURIComponent(c.phone || '')}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 bg-teal-500/15 px-3 py-1 text-[11px] font-semibold text-teal-300 hover:bg-teal-500/25"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" /> Book Slot
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-950 p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-bold text-white">Register Spa Customer</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRegister} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400">First Name *</label>
                  <input
                    type="text"
                    required
                    value={form.firstName}
                    onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                    className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Last Name</label>
                  <input
                    type="text"
                    value={form.lastName}
                    onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                    className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Phone</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Preferences / Allergies</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-teal-500 px-4 py-2 font-semibold text-slate-950 hover:bg-teal-400"
                >
                  {saving ? 'Saving…' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
