'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Save, Search, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';

type ItemRule = {
  mode: 'FIXED' | 'MULTIPLIER' | 'EXCLUDED';
  value?: number;
};

type CatalogItem = {
  id: string;
  name: string;
  price: number;
  kind: 'SERVICE' | 'RETAIL';
  group: string;
};

export function LoyaltyRulesCard() {
  const { isDesktopMode } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [minEarnSpend, setMinEarnSpend] = useState('5000');
  const [maxPointsPerOrder, setMaxPointsPerOrder] = useState('');
  const [itemRules, setItemRules] = useState<Record<string, ItemRule>>({});
  const [services, setServices] = useState<CatalogItem[]>([]);
  const [products, setProducts] = useState<CatalogItem[]>([]);
  const [search, setSearch] = useState('');
  const [filterKind, setFilterKind] = useState<'ALL' | 'SERVICE' | 'RETAIL' | 'OVERRIDES'>('ALL');

  async function load() {
    if (isDesktopMode) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/v1/spa/loyalty/rules', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      setMinEarnSpend(String(json.rules?.minEarnSpend ?? 5000));
      setMaxPointsPerOrder(
        json.rules?.maxPointsPerOrder != null ? String(json.rules.maxPointsPerOrder) : '',
      );
      setItemRules(json.rules?.itemRules ?? {});
      setServices(json.services ?? []);
      setProducts(json.products ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = [...services, ...products];
    return all.filter((item) => {
      if (filterKind === 'SERVICE' && item.kind !== 'SERVICE') return false;
      if (filterKind === 'RETAIL' && item.kind !== 'RETAIL') return false;
      if (filterKind === 'OVERRIDES' && !itemRules[item.id]) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.group.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [services, products, search, filterKind, itemRules]);

  function setItemMode(id: string, mode: 'DEFAULT' | 'FIXED' | 'MULTIPLIER' | 'EXCLUDED') {
    setItemRules((prev) => {
      const next = { ...prev };
      if (mode === 'DEFAULT') {
        delete next[id];
      } else if (mode === 'EXCLUDED') {
        next[id] = { mode: 'EXCLUDED' };
      } else if (mode === 'FIXED') {
        next[id] = { mode: 'FIXED', value: prev[id]?.mode === 'FIXED' ? (prev[id].value ?? 20) : 20 };
      } else {
        next[id] = {
          mode: 'MULTIPLIER',
          value: prev[id]?.mode === 'MULTIPLIER' ? (prev[id].value ?? 2) : 2,
        };
      }
      return next;
    });
  }

  function setItemValue(id: string, raw: string) {
    const num = Math.max(0, Number(raw) || 0);
    setItemRules((prev) => {
      const cur = prev[id];
      if (!cur || cur.mode === 'EXCLUDED') return prev;
      return { ...prev, [id]: { ...cur, value: num } };
    });
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/v1/spa/loyalty/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minEarnSpend: Math.max(0, Number(minEarnSpend) || 0),
          maxPointsPerOrder:
            maxPointsPerOrder.trim() === ''
              ? null
              : Math.max(1, Math.floor(Number(maxPointsPerOrder) || 1)),
          itemRules,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not save reward rules');
        return;
      }
      toast.success(json.message || 'Reward rules saved');
    } finally {
      setSaving(false);
    }
  }

  const overrideCount = Object.keys(itemRules).length;

  return (
    <section className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#0c1624] p-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Anti-Abuse &amp; Per-Item Reward Rules
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Block low-value point farming (e.g. ₦200 purchases), cap points per order, and set custom fixed points, multipliers, or exclusions per service/product.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || loading}
          onClick={save}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? 'Saving…' : 'Save Reward Rules'}
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-slate-400">Loading reward rules…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5 text-xs">
              <span className="font-semibold text-slate-200">Minimum Spend to Earn Points (₦)</span>
              <input
                type="number"
                min={0}
                step={500}
                value={minEarnSpend}
                onChange={(e) => setMinEarnSpend(e.target.value)}
                className="mt-1.5 h-9 w-full rounded-xl border border-white/10 bg-[#0c1624] px-3 text-xs text-white outline-none focus:border-amber-400"
              />
              <span className="mt-1 block text-[10px] text-slate-400">
                Any order below this amount earns <strong>0 points</strong>. Recommended: ₦5,000.
              </span>
            </label>
            <label className="block rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5 text-xs">
              <span className="font-semibold text-slate-200">Max Points Per Order (optional cap)</span>
              <input
                type="number"
                min={1}
                placeholder="No cap"
                value={maxPointsPerOrder}
                onChange={(e) => setMaxPointsPerOrder(e.target.value)}
                className="mt-1.5 h-9 w-full rounded-xl border border-white/10 bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400"
              />
              <span className="mt-1 block text-[10px] text-slate-400">
                Limits the maximum points awarded on any single transaction.
              </span>
            </label>
          </div>

          <div className="space-y-3 rounded-xl border border-white/[0.06] bg-[#08111e] p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search service or product…"
                  className="h-9 w-full rounded-xl border border-white/10 bg-[#0c1624] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['ALL', 'All'],
                    ['SERVICE', 'Services'],
                    ['RETAIL', 'Products'],
                    ['OVERRIDES', `Overrides (${overrideCount})`],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFilterKind(value)}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                      filterKind === value
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {filteredItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No items match this filter.</p>
              ) : (
                filteredItems.map((item) => {
                  const rule = itemRules[item.id];
                  const mode = rule?.mode ?? 'DEFAULT';
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-[#0c1624] px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">{item.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {item.kind === 'SERVICE' ? item.group : 'Product'} · ₦
                          {item.price.toLocaleString('en-NG')}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="w-36">
                          <SpaSelect
                            size="xs"
                            value={mode}
                            searchable={false}
                            onValueChange={(v) =>
                              setItemMode(
                                item.id,
                                v as 'DEFAULT' | 'FIXED' | 'MULTIPLIER' | 'EXCLUDED',
                              )
                            }
                            aria-label={`Points mode for ${item.name}`}
                            options={[
                              { value: 'DEFAULT', label: 'Default rate' },
                              { value: 'FIXED', label: 'Fixed points' },
                              { value: 'MULTIPLIER', label: 'Multiplier (×)' },
                              { value: 'EXCLUDED', label: 'Excluded (0 pts)' },
                            ]}
                          />
                        </div>
                        {(mode === 'FIXED' || mode === 'MULTIPLIER') && (
                          <input
                            type="number"
                            min={0}
                            step={mode === 'FIXED' ? 1 : 0.25}
                            value={rule?.value ?? 0}
                            onChange={(e) => setItemValue(item.id, e.target.value)}
                            className="h-8 w-20 rounded-lg border border-white/10 bg-[#08111e] px-2 text-[11px] text-white outline-none focus:border-amber-400"
                          />
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
