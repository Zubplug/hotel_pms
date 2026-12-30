'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, CalendarPlus, Search, Sparkles, UserPlus, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useSpaShellRoutes } from '@/lib/spa/useSpaShellRoutes';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  spaCardClass,
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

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
  const { calendarHref } = useSpaShellRoutes();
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

  const vipCount = useMemo(() => customers.filter((c) => c.isVip).length, [customers]);
  const totalVisits = useMemo(
    () => customers.reduce((sum, c) => sum + Number(c._count?.spaAppointments ?? 0), 0),
    [customers],
  );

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
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Spa CRM & Guest Directory"
        title="Customer Directory"
        description={`Register walk-in & returning Spa clients${
          operatingMode === 'HOTEL_INTEGRATED' ? ' alongside checked-in hotel guests' : ''
        }, review loyalty wallets, and launch bookings in one click.`}
        badges={
          isDesktop ? (
            <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
              Offline-Ready
            </span>
          ) : undefined
        }
        actions={
          <button type="button" onClick={() => setModalOpen(true)} className={spaPrimaryBtnClass}>
            <UserPlus className="h-3.5 w-3.5" />
            Register Customer
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard label="Matched Clients" value={customers.length} sublabel="Active profiles" icon={Users} tone="rose" />
        <SpaKpiCard label="VIP Clients" value={vipCount} sublabel="Flagged high-value" icon={Sparkles} tone="gold" />
        <SpaKpiCard label="Total Spa Visits" value={totalVisits} sublabel="Booked appointments" icon={CalendarPlus} tone="teal" />
        <SpaKpiCard
          label="In-House Guests"
          value={operatingMode === 'HOTEL_INTEGRATED' ? inHouseGuests.length : '—'}
          sublabel={operatingMode === 'HOTEL_INTEGRATED' ? 'Checked-in hotel rooms' : 'Standalone mode'}
          icon={Building2}
          tone="sky"
        />
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, phone, email, or hotel room…"
          className={`${spaInputClass} pl-10`}
        />
      </div>

      {operatingMode === 'HOTEL_INTEGRATED' && inHouseGuests.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-sky-400/20 bg-sky-500/[0.05] p-4 sm:p-5">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
            <Building2 className="h-4 w-4" /> Checked-In Hotel Guests ({inHouseGuests.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {inHouseGuests.map((g) => (
              <div
                key={g.reservationId}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white">{g.customerName}</div>
                  <div className="text-[11px] text-sky-300">Room {g.roomNumber}</div>
                </div>
                <Link
                  href={`${calendarHref}?customerType=HOTEL_GUEST&guestId=${encodeURIComponent(g.guestId)}&reservationId=${encodeURIComponent(g.reservationId)}&roomNumber=${encodeURIComponent(g.roomNumber)}&customerName=${encodeURIComponent(g.customerName)}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200 transition hover:bg-teal-500/25"
                >
                  <CalendarPlus className="h-3.5 w-3.5" /> Book
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className={`${spaCardClass} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className={spaTableHeadClass}>
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Spa Visits</th>
                <th className="px-4 py-3">Points Wallet</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Loading directory…
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6">
                    <SpaEmptyState
                      icon={Users}
                      title="No customers matched"
                      description="Register a walk-in client profile to start tracking visits and loyalty rewards."
                      compact
                      action={
                        <button type="button" onClick={() => setModalOpen(true)} className={spaPrimaryBtnClass}>
                          <UserPlus className="h-3.5 w-3.5" /> Register Customer
                        </button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                customers.map((c) => {
                  const fullName = `${c.firstName} ${c.lastName}`.trim();
                  return (
                    <tr key={c.id} className="transition hover:bg-white/[0.025]">
                      <td className="px-4 py-3 font-semibold text-white">
                        <div className="flex items-center gap-2">
                          <span>{fullName}</span>
                          {c.isVip && (
                            <span className="rounded-full border border-[#d4a853]/30 bg-[#d4a853]/15 px-2 py-0.5 text-[10px] font-bold text-[#e5c177]">
                              VIP
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300 tabular-nums">{c.phone || '—'}</td>
                      <td className="px-4 py-3 text-slate-400">{c.email || '—'}</td>
                      <td className="px-4 py-3 font-medium text-slate-200 tabular-nums">
                        {c._count?.spaAppointments ?? 0}
                      </td>
                      <td className="px-4 py-3">
                        {c.spaLoyaltyAccounts?.[0] ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4a853]/30 bg-[#d4a853]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#e5c177] tabular-nums">
                            {Number(c.spaLoyaltyAccounts[0].pointsBalance).toLocaleString()} pts •{' '}
                            {c.spaLoyaltyAccounts[0].tierName}
                          </span>
                        ) : (
                          <span className="text-slate-500">0 pts</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`${calendarHref}?customerType=EXTERNAL&guestId=${encodeURIComponent(c.id)}&customerName=${encodeURIComponent(fullName)}&customerPhone=${encodeURIComponent(c.phone || '')}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/10 px-3 py-1.5 text-[11px] font-semibold text-teal-200 transition hover:bg-teal-500/20"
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
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0c1624] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-semibold text-white">Register Spa Customer</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRegister} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-400">First Name *</label>
                  <input
                    type="text"
                    required
                    value={form.firstName}
                    onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                    className={spaInputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Last Name</label>
                  <input
                    type="text"
                    value={form.lastName}
                    onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                    className={spaInputClass}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Phone</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className={spaInputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className={spaInputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Preferences / Allergies</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className={spaInputClass}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className={spaSecondaryBtnClass}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={spaPrimaryBtnClass}>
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
