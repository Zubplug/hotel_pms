'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  Mail,
  Phone,
  Search,
  ShoppingBag,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  SpaEmptyState,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { PosWalkInGuestModal } from '@/components/spa/pos/PosWalkInGuestModal';

export default function SpaPosCustomersPage() {
  const { provider } = useLodgeCoreProvider();

  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);

  const runSearch = useCallback(
    async (term: string) => {
      setLoading(true);
      try {
        const res = await provider.spa.searchCustomers(term.trim());
        if (res.error) toast.error(res.error);
        const list = res.data?.customers ?? res.data?.guests ?? res.data ?? [];
        setCustomers(Array.isArray(list) ? list : []);
      } finally {
        setLoading(false);
      }
    },
    [provider.spa],
  );

  useEffect(() => {
    void runSearch('');
  }, [runSearch]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Cashier Lookup"
        title="Customers & Entitlements"
        description="Search customers, register walk-in guests, check loyalty balances, and jump straight to the POS Register."
        actions={
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-4 text-xs font-bold text-[#041410]"
          >
            <UserPlus className="h-4 w-4" />
            Register Walk-in
          </button>
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query);
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by customer name, phone number, or email…"
            className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="h-11 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          {loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      <SpaSectionCard title={`Results (${customers.length})`} icon={Users}>
        {customers.length === 0 ? (
          <SpaEmptyState
            compact
            icon={Users}
            title="No matching customers found"
            description="Register a walk-in guest to attach sales, loyalty points, and receipts."
            action={
              <button
                type="button"
                onClick={() => setRegisterOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-[#041410]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Register Walk-in
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {customers.map((c) => {
              const name =
                c.customerName ||
                `${c.firstName || ''} ${c.lastName || ''}`.trim() ||
                'Guest';
              const points = Number(c.loyaltyPoints ?? c.pointsBalance ?? 0);
              return (
                <article
                  key={c.id || c.guestId || name}
                  className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#08111e] p-4"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-white">{name}</h3>
                      {points > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#d4a853]/30 bg-[#d4a853]/10 px-2 py-0.5 text-[10px] font-semibold text-[#e5c177]">
                          <Award className="h-3 w-3" />
                          {points.toLocaleString()} pts
                        </span>
                      )}
                    </div>
                    {c.phone && (
                      <p className="flex items-center gap-1.5 truncate text-xs text-slate-400">
                        <Phone className="h-3 w-3 shrink-0" />
                        {c.phone}
                      </p>
                    )}
                    {c.email && (
                      <p className="flex items-center gap-1.5 truncate text-xs text-slate-400">
                        <Mail className="h-3 w-3 shrink-0" />
                        {c.email}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 border-t border-white/[0.06] pt-3">
                    <Link
                      href="/spa-pos/register"
                      className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500/15 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-400/30 hover:bg-emerald-500/25"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      Start Sale
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </SpaSectionCard>

      <PosWalkInGuestModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onCreated={() => {
          void runSearch(query);
        }}
      />
    </div>
  );
}
