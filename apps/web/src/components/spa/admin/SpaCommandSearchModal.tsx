'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search, User, X } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

export type SpaCommandNavItem = {
  name: string;
  href: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
};

type CustomerResult = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  email?: string | null;
};

export function SpaCommandSearchModal({
  open,
  onClose,
  navItems,
}: {
  open: boolean;
  onClose: () => void;
  navItems: SpaCommandNavItem[];
}) {
  const router = useRouter();
  const { provider } = useLodgeCoreProvider();
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<CustomerResult[]>([]);
  const [searchingCustomers, setSearchingCustomers] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setCustomers([]);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setCustomers([]);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setSearchingCustomers(true);
      const res = await provider.spa.searchCustomers(trimmed).catch(() => ({ data: null, error: null }));
      if (!active) return;
      setSearchingCustomers(false);
      const rows = Array.isArray(res.data?.customers)
        ? res.data.customers
        : Array.isArray(res.data)
          ? res.data
          : [];
      setCustomers(rows.slice(0, 5));
    }, 240);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query, provider]);

  const filteredPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navItems.slice(0, 8);
    return navItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q),
    );
  }, [navItems, query]);

  if (!open) return null;

  function go(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/65 px-4 pt-[12vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Global Spa Search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0c1624] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page or search customers by name/phone..."
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3">
          <div>
            <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              Pages &amp; Modules
            </p>
            {filteredPages.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-slate-500">No matching pages found.</p>
            ) : (
              <div className="space-y-0.5">
                {filteredPages.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => go(item.href)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/[0.06] transition"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-4 w-4 shrink-0 text-[#d894a3]" />
                        <span className="truncate font-medium">{item.name}</span>
                        <span className="text-[10px] text-slate-500">{item.section}</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {query.trim().length >= 2 && (
            <div>
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Customers {searchingCustomers ? '(searching...)' : ''}
              </p>
              {customers.length === 0 && !searchingCustomers ? (
                <p className="px-2.5 py-2 text-xs text-slate-500">No matching customers found.</p>
              ) : (
                <div className="space-y-0.5">
                  {customers.map((c) => {
                    const name = `${c.firstName || ''} ${c.lastName || ''}`.trim() || 'Guest';
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => go('/spa/customers')}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/[0.06] transition"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-500/10 text-teal-300">
                            <User className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{name}</span>
                            <span className="block truncate text-[10px] text-slate-500">
                              {[c.phone, c.email].filter(Boolean).join(' • ') || 'Registered Spa Guest'}
                            </span>
                          </span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.06] bg-[#08111e] px-4 py-2 text-[10px] text-slate-500">
          <span>Search respects your role permissions</span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
}
